using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Security;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace IronGateLock
{
    public class LockedGameEntry
    {
        public string Id { get; set; }
        public string Name { get; set; }
        public List<string> ExecutablePaths { get; set; }
        public bool IsValorant { get; set; }
        public string AddedAtIso { get; set; }

        public LockedGameEntry()
        {
            ExecutablePaths = new List<string>();
        }
    }

    public class AssignedProblemState
    {
        public string TitleSlug { get; set; }
        public string Title { get; set; }
        public string Difficulty { get; set; }
        public string Category { get; set; }
        public bool IsRevision { get; set; }
        public long ArenaStartedUnix { get; set; }
        public int AuthenticKeystrokes { get; set; }
        public int UniqueTokenCount { get; set; }
        public int ActiveCodingSeconds { get; set; }
        public int BlockedPasteCount { get; set; }
        public bool KeystrokeProofOk { get; set; }
        public bool VivaPassed { get; set; }
        public bool LeetCodeAcceptedOk { get; set; }
        public int VideoWatchedSeconds { get; set; }
        public bool VideoWatchedOk { get; set; }
        public string VerifiedSubmissionId { get; set; }
        public long CompletedAtUnix { get; set; }
    }

    public class VaultState
    {
        public int SettingsSchemaVersion { get; set; }
        public bool StrictLockActive { get; set; }
        public string LeetCodeUsername { get; set; }
        public bool IsUsernameVerifiedByLogin { get; set; }
        public string CloudJudgeUrl { get; set; }
        public string CloudSharedSecret { get; set; }
        public List<LockedGameEntry> LockedGames { get; set; }
        public List<string> FreeDays { get; set; }
        public int DailyTarget { get; set; }
        public int UnlockDurationHours { get; set; }
        public bool RequireVideoWatch { get; set; }
        public int RequiredVideoSeconds { get; set; }
        public string PasteMode { get; set; }
        public List<string> SelectedTopics { get; set; }
        public string MixMode { get; set; }
        public bool BlockSolutionsTabs { get; set; }
        public string ActiveGamingDayKey { get; set; }
        public int BaselineTotalSolved { get; set; }
        public List<AssignedProblemState> DailyProblems { get; set; }
        public Dictionary<string, string> SolvedSlugDates { get; set; }
        public long UnlockedUntilUnixUtc { get; set; }
        public long GraceStartedUnixUtc { get; set; }
        public long LastInterceptUnixUtc { get; set; }
        public string LastBlockedProcessName { get; set; }
        public string UiExecutablePath { get; set; }

        public VaultState()
        {
            SettingsSchemaVersion = 2;
            StrictLockActive = false;
            LeetCodeUsername = "";
            IsUsernameVerifiedByLogin = false;
            CloudJudgeUrl = "";
            CloudSharedSecret = "";
            LockedGames = new List<LockedGameEntry>();
            FreeDays = new List<string> { "Saturday" };
            DailyTarget = 5;
            UnlockDurationHours = 0;
            RequireVideoWatch = true;
            RequiredVideoSeconds = 300;
            PasteMode = "internal_only";
            SelectedTopics = new List<string>();
            MixMode = "mixed";
            BlockSolutionsTabs = true;
            ActiveGamingDayKey = "";
            BaselineTotalSolved = -1;
            DailyProblems = new List<AssignedProblemState>();
            SolvedSlugDates = new Dictionary<string, string>();
            UnlockedUntilUnixUtc = 0;
            GraceStartedUnixUtc = 0;
            LastInterceptUnixUtc = 0;
            LastBlockedProcessName = "";
            UiExecutablePath = "";
        }
    }

    public static class TrustedTimeOracle
    {
        private static readonly object SyncRoot = new object();
        private static DateTime _lastSyncedUtc = DateTime.MinValue;
        private static long _lastSyncTickMs = 0;
        private static bool _hasValidSync = false;
        private static string _lastSource = "UNVERIFIED";

        private static readonly string[] TimeEndpoints = new string[]
        {
            "https://www.google.com",
            "https://leetcode.com",
            "https://www.cloudflare.com"
        };

        [System.Runtime.InteropServices.DllImport("kernel32.dll")]
        private static extern ulong GetTickCount64();

        public static bool TryGetVerifiedUtc(out DateTime utcNow, out string source)
        {
            lock (SyncRoot)
            {
                long nowTick = (long)GetTickCount64();
                if (_hasValidSync && (nowTick - _lastSyncTickMs) < 180000L && (nowTick >= _lastSyncTickMs))
                {
                    utcNow = _lastSyncedUtc.AddMilliseconds(nowTick - _lastSyncTickMs);
                    source = _lastSource;
                    return true;
                }
            }

            List<DateTime> samples = new List<DateTime>();
            string usedSource = "";

            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;

            foreach (string url in TimeEndpoints)
            {
                try
                {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
                    req.Method = "HEAD";
                    req.Timeout = 4500;
                    req.ReadWriteTimeout = 4500;
                    req.UserAgent = "GameLockTimeOracle/2.0";
                    req.KeepAlive = false;

                    using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                    {
                        string dateHeader = resp.Headers["Date"];
                        if (!string.IsNullOrEmpty(dateHeader))
                        {
                            DateTime parsed;
                            if (DateTime.TryParseExact(
                                dateHeader,
                                "r",
                                CultureInfo.InvariantCulture,
                                DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal,
                                out parsed))
                            {
                                samples.Add(parsed.ToUniversalTime());
                                if (string.IsNullOrEmpty(usedSource))
                                {
                                    usedSource = url;
                                }
                            }
                        }
                    }
                }
                catch { }
            }

            if (samples.Count > 0)
            {
                samples.Sort();
                DateTime chosen = samples[samples.Count / 2];
                lock (SyncRoot)
                {
                    _lastSyncedUtc = chosen;
                    _lastSyncTickMs = (long)GetTickCount64();
                    _hasValidSync = true;
                    _lastSource = usedSource + " (" + samples.Count + " TLS sources)";
                    utcNow = chosen;
                    source = _lastSource;
                    return true;
                }
            }

            lock (SyncRoot)
            {
                long nowTick = (long)GetTickCount64();
                if (_hasValidSync && (nowTick - _lastSyncTickMs) < 600000L && (nowTick >= _lastSyncTickMs))
                {
                    utcNow = _lastSyncedUtc.AddMilliseconds(nowTick - _lastSyncTickMs);
                    source = _lastSource + " [cached-monotonic]";
                    return true;
                }
            }

            utcNow = DateTime.MinValue;
            source = "OFFLINE_FAIL_CLOSED";
            return false;
        }

        public static DateTime GetBestKnownUtcFast()
        {
            lock (SyncRoot)
            {
                if (_hasValidSync)
                {
                    long nowTick = (long)GetTickCount64();
                    if (nowTick >= _lastSyncTickMs)
                    {
                        return _lastSyncedUtc.AddMilliseconds(nowTick - _lastSyncTickMs);
                    }
                }
            }
            return DateTime.UtcNow;
        }

        public static DateTime UtcToIst(DateTime utc)
        {
            return utc.AddMinutes(330);
        }

        public static long ToUnixSeconds(DateTime utc)
        {
            return (long)(utc - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalSeconds;
        }

        public static DateTime FromUnixSeconds(long unix)
        {
            return new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddSeconds(unix);
        }

        public static string GetGamingDayKey(DateTime istNow)
        {
            DateTime shifted = istNow.AddHours(-5);
            return shifted.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }

        public static DateTime GetGamingDayStartUtc(DateTime istNow)
        {
            DateTime gamingDate = istNow.AddHours(-5).Date;
            DateTime startIst = gamingDate.AddHours(5);
            return startIst.AddMinutes(-330);
        }

        public static DateTime GetTonightCutoffUtc(DateTime istNow)
        {
            return GetGamingDayStartUtc(istNow).AddDays(1);
        }

        public static DateTime ComputeCodingUnlockUntilUtc(DateTime utcNow, DateTime istNow, int unlockDurationHours = 24)
        {
            DateTime next5AmUtc = GetTonightCutoffUtc(istNow);
            if (unlockDurationHours <= 0)
            {
                return next5AmUtc;
            }
            DateTime plusHoursUtc = utcNow.AddHours(unlockDurationHours);
            return plusHoursUtc > next5AmUtc ? plusHoursUtc : next5AmUtc;
        }

        public static bool IsFreeDay(DateTime istNow, List<string> freeDays)
        {
            if (freeDays == null || freeDays.Count == 0) return false;
            string todayName = istNow.DayOfWeek.ToString();
            foreach (string d in freeDays)
            {
                if (!string.IsNullOrEmpty(d) && string.Equals(d.Trim(), todayName, StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
            }
            return false;
        }

        public static bool IsInAfterCutoffCurfew(DateTime istNow)
        {
            return false;
        }
    }

    public enum ValorantMatchState
    {
        NotInMatch = 0,
        InMatch = 1,
        Unknown = -1
    }

    public static class ValorantMatchInspector
    {
        public static string CustomLockfileOverridePath = "";

        /// <summary>
        /// Fail-safe match inspection: only a decoded, definitive sessionLoopState of the LOCAL player
        /// yields NotInMatch. Timeouts, empty/missing presence data, or parse issues yield Unknown so an
        /// ongoing match is never killed because of a transient Riot client API glitch.
        /// </summary>
        public static ValorantMatchState InspectValorantMatchState(out string loopStateDetail)
        {
            loopStateDetail = "NO_LOCKFILE";
            List<string> candidateLockfiles = new List<string>();

            if (!string.IsNullOrEmpty(CustomLockfileOverridePath) && File.Exists(CustomLockfileOverridePath))
            {
                candidateLockfiles.Add(CustomLockfileOverridePath);
            }

            try
            {
                string usersRoot = @"C:\Users";
                if (Directory.Exists(usersRoot))
                {
                    foreach (string userDir in Directory.GetDirectories(usersRoot))
                    {
                        string lf = Path.Combine(userDir, @"AppData\Local\Riot Games\Riot Client\Config\lockfile");
                        if (File.Exists(lf))
                        {
                            candidateLockfiles.Add(lf);
                        }
                    }
                }
            }
            catch { }

            foreach (string lockfilePath in candidateLockfiles)
            {
                try
                {
                    string rawContent = ReadSharedFileText(lockfilePath);
                    if (string.IsNullOrWhiteSpace(rawContent)) continue;

                    string[] parts = rawContent.Trim().Split(':');
                    if (parts.Length < 5) continue;

                    int port;
                    if (!int.TryParse(parts[2], out port)) continue;
                    string password = parts[3];
                    string protocol = parts[4].Trim().ToLowerInvariant();
                    string scheme = (protocol == "http") ? "http" : "https";

                    string authHeader = "Basic " + Convert.ToBase64String(Encoding.UTF8.GetBytes("riot:" + password));
                    string baseUrl = string.Format("{0}://127.0.0.1:{1}", scheme, port);

                    string selfPuuid = "";
                    string sessionJson = LocalRiotGet(baseUrl + "/chat/v1/session", authHeader);
                    if (!string.IsNullOrEmpty(sessionJson))
                    {
                        JavaScriptSerializer jss = new JavaScriptSerializer();
                        Dictionary<string, object> sessionObj = jss.Deserialize<Dictionary<string, object>>(sessionJson);
                        if (sessionObj != null && sessionObj.ContainsKey("puuid") && sessionObj["puuid"] != null)
                        {
                            selfPuuid = sessionObj["puuid"].ToString();
                        }
                    }

                    string presencesJson = LocalRiotGet(baseUrl + "/chat/v4/presences", authHeader);
                    if (string.IsNullOrEmpty(presencesJson))
                    {
                        loopStateDetail = "PRESENCES_UNREACHABLE";
                        continue;
                    }

                    JavaScriptSerializer serializer = new JavaScriptSerializer();
                    serializer.MaxJsonLength = 4 * 1024 * 1024;
                    Dictionary<string, object> root = serializer.Deserialize<Dictionary<string, object>>(presencesJson);
                    if (root == null || !root.ContainsKey("presences"))
                    {
                        loopStateDetail = "PRESENCES_PARSE_FAILED";
                        continue;
                    }

                    System.Collections.ArrayList presences = root["presences"] as System.Collections.ArrayList;
                    if (presences == null || presences.Count == 0)
                    {
                        loopStateDetail = "PRESENCES_EMPTY";
                        continue;
                    }

                    bool anyInGame = false;
                    bool selfDefinitiveMenus = false;
                    bool sawSelfPresence = false;

                    foreach (object item in presences)
                    {
                        Dictionary<string, object> p = item as Dictionary<string, object>;
                        if (p == null) continue;

                        string puuid = p.ContainsKey("puuid") && p["puuid"] != null ? p["puuid"].ToString() : "";
                        string product = p.ContainsKey("product") && p["product"] != null ? p["product"].ToString() : "";

                        if (!string.Equals(product, "valorant", StringComparison.OrdinalIgnoreCase))
                        {
                            continue;
                        }

                        // When the self puuid is known, only the local player's presence counts.
                        // When it is unknown (session API hiccup), treat ANY valorant INGAME signal as
                        // in-match (optimistic) but never as a definitive NotInMatch.
                        if (!string.IsNullOrEmpty(selfPuuid) &&
                            !string.Equals(puuid, selfPuuid, StringComparison.OrdinalIgnoreCase))
                        {
                            continue;
                        }
                        if (!string.IsNullOrEmpty(selfPuuid))
                        {
                            sawSelfPresence = true;
                        }

                        if (p.ContainsKey("private") && p["private"] != null)
                        {
                            string b64 = p["private"].ToString();
                            if (!string.IsNullOrEmpty(b64))
                            {
                                string decodedJson = Encoding.UTF8.GetString(Convert.FromBase64String(b64));
                                Dictionary<string, object> priv = serializer.Deserialize<Dictionary<string, object>>(decodedJson);
                                if (priv != null && priv.ContainsKey("sessionLoopState") && priv["sessionLoopState"] != null)
                                {
                                    string loopState = priv["sessionLoopState"].ToString().ToUpperInvariant();
                                    loopStateDetail = loopState;
                                    if (loopState == "INGAME" || loopState == "PREGAME")
                                    {
                                        anyInGame = true;
                                    }
                                    else if (!string.IsNullOrEmpty(selfPuuid))
                                    {
                                        selfDefinitiveMenus = true;
                                    }
                                }
                            }
                        }
                    }

                    if (anyInGame)
                    {
                        return ValorantMatchState.InMatch;
                    }
                    if (selfDefinitiveMenus)
                    {
                        return ValorantMatchState.NotInMatch;
                    }
                    loopStateDetail = sawSelfPresence ? "SELF_NO_LOOPSTATE" : "SELF_PRESENCE_MISSING";
                }
                catch (Exception ex)
                {
                    loopStateDetail = "ERROR:" + ex.Message;
                }
            }

            return ValorantMatchState.Unknown;
        }

        public static bool IsInActiveValorantMatch(out string loopStateDetail)
        {
            ValorantMatchState st = InspectValorantMatchState(out loopStateDetail);
            return st == ValorantMatchState.InMatch;
        }

        private static string ReadSharedFileText(string path)
        {
            using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (StreamReader sr = new StreamReader(fs, Encoding.UTF8))
            {
                return sr.ReadToEnd();
            }
        }

        private static string LocalRiotGet(string url, string authHeader)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = "GET";
            req.Accept = "application/json";
            req.Timeout = 3500;
            req.ReadWriteTimeout = 3500;
            req.Headers["Authorization"] = authHeader;

            req.ServerCertificateValidationCallback = delegate(object sender, X509Certificate cert, X509Chain chain, SslPolicyErrors errors)
            {
                HttpWebRequest r = sender as HttpWebRequest;
                if (r != null && r.RequestUri != null && r.RequestUri.Host == "127.0.0.1")
                {
                    return true;
                }
                return errors == SslPolicyErrors.None;
            };

            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                return sr.ReadToEnd();
            }
        }
    }

    public static class LeetCodeServerVerifier
    {
        public static string GraphQlEndpointUrl = "https://leetcode.com/graphql";

        public static bool FetchUserStatsAndRecentAc(
            string username,
            out int totalUniqueSolved,
            out List<Dictionary<string, string>> recentAccepted,
            out string error)
        {
            totalUniqueSolved = -1;
            recentAccepted = new List<Dictionary<string, string>>();
            error = "";

            if (string.IsNullOrWhiteSpace(username))
            {
                error = "LeetCode username is empty.";
                return false;
            }

            try
            {
                ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(GraphQlEndpointUrl);
                req.Method = "POST";
                req.ContentType = "application/json";
                req.UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) GameLockVerifier/2.0";
                req.Referer = "https://leetcode.com/";
                req.Timeout = 8000;

                string gql = @"query verifyCoder($username: String!) {
                    matchedUser(username: $username) {
                        submitStatsGlobal {
                            acSubmissionNum {
                                difficulty
                                count
                            }
                        }
                    }
                    recentAcSubmissionList(username: $username, limit: 20) {
                        id
                        title
                        titleSlug
                        timestamp
                    }
                }";

                JavaScriptSerializer jss = new JavaScriptSerializer();
                Dictionary<string, object> payloadObj = new Dictionary<string, object>();
                payloadObj["query"] = gql;
                Dictionary<string, object> vars = new Dictionary<string, object>();
                vars["username"] = username.Trim();
                payloadObj["variables"] = vars;

                byte[] bodyBytes = Encoding.UTF8.GetBytes(jss.Serialize(payloadObj));
                req.ContentLength = bodyBytes.Length;
                using (Stream reqStream = req.GetRequestStream())
                {
                    reqStream.Write(bodyBytes, 0, bodyBytes.Length);
                }

                string responseText;
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                {
                    responseText = sr.ReadToEnd();
                }

                Dictionary<string, object> root = jss.Deserialize<Dictionary<string, object>>(responseText);
                if (root == null || !root.ContainsKey("data") || root["data"] == null)
                {
                    error = "Invalid GraphQL response from LeetCode.";
                    return false;
                }

                Dictionary<string, object> data = root["data"] as Dictionary<string, object>;
                if (data["matchedUser"] == null)
                {
                    error = "LeetCode user '" + username + "' not found.";
                    return false;
                }

                Dictionary<string, object> matchedUser = data["matchedUser"] as Dictionary<string, object>;
                Dictionary<string, object> statsGlobal = matchedUser["submitStatsGlobal"] as Dictionary<string, object>;
                System.Collections.ArrayList acNums = statsGlobal["acSubmissionNum"] as System.Collections.ArrayList;
                if (acNums != null)
                {
                    foreach (object entryObj in acNums)
                    {
                        Dictionary<string, object> entry = entryObj as Dictionary<string, object>;
                        if (entry != null && entry.ContainsKey("difficulty") && entry["difficulty"].ToString() == "All")
                        {
                            totalUniqueSolved = Convert.ToInt32(entry["count"]);
                        }
                    }
                }

                System.Collections.ArrayList recents = data["recentAcSubmissionList"] as System.Collections.ArrayList;
                if (recents != null)
                {
                    foreach (object rObj in recents)
                    {
                        Dictionary<string, object> r = rObj as Dictionary<string, object>;
                        if (r != null)
                        {
                            Dictionary<string, string> item = new Dictionary<string, string>();
                            item["id"] = r.ContainsKey("id") && r["id"] != null ? r["id"].ToString() : "";
                            item["title"] = r.ContainsKey("title") && r["title"] != null ? r["title"].ToString() : "";
                            item["titleSlug"] = r.ContainsKey("titleSlug") && r["titleSlug"] != null ? r["titleSlug"].ToString() : "";
                            item["timestamp"] = r.ContainsKey("timestamp") && r["timestamp"] != null ? r["timestamp"].ToString() : "0";
                            recentAccepted.Add(item);
                        }
                    }
                }

                return true;
            }
            catch (Exception ex)
            {
                error = "LeetCode API error: " + ex.Message;
                return false;
            }
        }
    }

    public class LockEngine
    {
        private readonly object _stateLock = new object();
        private readonly string _vaultDir;
        private readonly string _vaultFilePath;
        private readonly string _logFilePath;
        private readonly bool _isDevTestMode;
        private readonly int _ipcPort;

        private static readonly byte[] VaultEntropy = Encoding.UTF8.GetBytes("IronGateLock::VanguardSafeVault::2026::v1");

        private VaultState _state;
        private HttpListener _ipcServer;
        private Thread _ipcThread;
        private Thread _enforcerThread;
        private volatile bool _running;

        private string _currentEffectiveMode = "BOOTING";
        private string _currentTimeSource = "INIT";
        private string _lastMatchLoopState = "NONE";
        private Dictionary<string, bool> _appliedAclLockedPaths = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
        private Dictionary<string, bool> _appliedIfeoLockedExes = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);

        public LockEngine(string vaultDir, int ipcPort, bool isDevTestMode)
        {
            _vaultDir = vaultDir;
            _vaultFilePath = Path.Combine(_vaultDir, "vault.dat");
            _logFilePath = Path.Combine(_vaultDir, "irongate.log");
            _ipcPort = ipcPort;
            _isDevTestMode = isDevTestMode;
            Directory.CreateDirectory(_vaultDir);
            LoadVault();
        }

        public void Start()
        {
            _running = true;
            AutoDetectValorantIfConfigured();

            _enforcerThread = new Thread(EnforcerLoop);
            _enforcerThread.IsBackground = true;
            _enforcerThread.Start();

            _ipcThread = new Thread(IpcServerLoop);
            _ipcThread.IsBackground = true;
            _ipcThread.Start();

            Log("GameLock LockEngine started on 127.0.0.1:" + _ipcPort + " (DevTestMode=" + _isDevTestMode + ")");
        }

        public void Stop()
        {
            _running = false;
            try
            {
                if (_ipcServer != null && _ipcServer.IsListening)
                {
                    _ipcServer.Stop();
                }
            }
            catch { }
        }

        private void Log(string msg)
        {
            string line = string.Format("[{0}] {1}", TrustedTimeOracle.GetBestKnownUtcFast().ToString("o"), msg);
            try
            {
                Console.WriteLine(line);
                File.AppendAllText(_logFilePath, line + Environment.NewLine);
            }
            catch { }
        }

        private void LoadVault()
        {
            lock (_stateLock)
            {
                if (!File.Exists(_vaultFilePath))
                {
                    _state = new VaultState();
                    if (_isDevTestMode) _state.RequireVideoWatch = false;
                    SaveVaultUnlocked();
                    return;
                }

                try
                {
                    byte[] encrypted = File.ReadAllBytes(_vaultFilePath);
                    byte[] plain = ProtectedData.Unprotect(encrypted, VaultEntropy, DataProtectionScope.LocalMachine);
                    string json = Encoding.UTF8.GetString(plain);
                    JavaScriptSerializer jss = new JavaScriptSerializer();
                    jss.MaxJsonLength = 8 * 1024 * 1024;
                    _state = jss.Deserialize<VaultState>(json) ?? new VaultState();
                    if (_state.FreeDays == null)
                    {
                        _state.FreeDays = new List<string> { "Saturday" };
                    }
                    if (_state.SettingsSchemaVersion < 2)
                    {
                        if (_state.DailyTarget <= 0) _state.DailyTarget = 5;
                        if (_state.UnlockDurationHours < 0) _state.UnlockDurationHours = 0;
                        _state.RequireVideoWatch = !_isDevTestMode;
                        if (_state.RequiredVideoSeconds <= 0) _state.RequiredVideoSeconds = 300;
                        if (string.IsNullOrEmpty(_state.PasteMode)) _state.PasteMode = "internal_only";
                        if (_state.SelectedTopics == null) _state.SelectedTopics = new List<string>();
                        if (string.IsNullOrEmpty(_state.MixMode)) _state.MixMode = "mixed";
                        _state.BlockSolutionsTabs = true;
                        _state.SettingsSchemaVersion = 2;
                        SaveVaultUnlocked();
                    }
                    else
                    {
                        if (_state.DailyTarget < 1 || _state.DailyTarget > 10) _state.DailyTarget = 5;
                        if (_state.RequiredVideoSeconds < 30) _state.RequiredVideoSeconds = 300;
                        if (string.IsNullOrEmpty(_state.PasteMode)) _state.PasteMode = "internal_only";
                        if (_state.SelectedTopics == null) _state.SelectedTopics = new List<string>();
                        if (string.IsNullOrEmpty(_state.MixMode)) _state.MixMode = "mixed";
                    }
                }
                catch (Exception ex)
                {
                    Log("Vault load error (failing closed): " + ex.Message);
                    _state = new VaultState();
                }
            }
        }

        private void SaveVaultUnlocked()
        {
            try
            {
                JavaScriptSerializer jss = new JavaScriptSerializer();
                jss.MaxJsonLength = 8 * 1024 * 1024;
                string json = jss.Serialize(_state);
                byte[] plain = Encoding.UTF8.GetBytes(json);
                byte[] encrypted = ProtectedData.Protect(plain, VaultEntropy, DataProtectionScope.LocalMachine);
                string tmp = _vaultFilePath + ".tmp";
                File.WriteAllBytes(tmp, encrypted);
                if (File.Exists(_vaultFilePath))
                {
                    File.Replace(tmp, _vaultFilePath, null);
                }
                else
                {
                    File.Move(tmp, _vaultFilePath);
                }
            }
            catch (Exception ex)
            {
                Log("Vault save error: " + ex.Message);
            }
        }

        public static List<string> DetectValorantPaths()
        {
            List<string> found = new List<string>();
            try
            {
                string manifestPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), @"Riot Games\RiotClientInstalls.json");
                if (File.Exists(manifestPath))
                {
                    string json = File.ReadAllText(manifestPath, Encoding.UTF8);
                    JavaScriptSerializer jss = new JavaScriptSerializer();
                    Dictionary<string, object> data = jss.Deserialize<Dictionary<string, object>>(json);
                    if (data != null)
                    {
                        if (data.ContainsKey("rc_live") && data["rc_live"] != null)
                        {
                            AddNormalizedIfExists(found, data["rc_live"].ToString());
                        }
                        if (data.ContainsKey("rc_default") && data["rc_default"] != null)
                        {
                            AddNormalizedIfExists(found, data["rc_default"].ToString());
                        }
                        if (data.ContainsKey("associated_client") && data["associated_client"] is Dictionary<string, object>)
                        {
                            Dictionary<string, object> assoc = (Dictionary<string, object>)data["associated_client"];
                            foreach (string gameRoot in assoc.Keys)
                            {
                                if (gameRoot.IndexOf("VALORANT", StringComparison.OrdinalIgnoreCase) >= 0)
                                {
                                    string normRoot = gameRoot.Replace('/', '\\');
                                    AddNormalizedIfExists(found, Path.Combine(normRoot, "VALORANT.exe"));
                                    AddNormalizedIfExists(found, Path.Combine(normRoot, @"ShooterGame\Binaries\Win64\VALORANT-Win64-Shipping.exe"));
                                }
                                if (assoc[gameRoot] != null)
                                {
                                    AddNormalizedIfExists(found, assoc[gameRoot].ToString());
                                }
                            }
                        }
                    }
                }

                foreach (DriveInfo d in DriveInfo.GetDrives())
                {
                    if (d.DriveType != DriveType.Fixed || !d.IsReady) continue;
                    string riotRoot = Path.Combine(d.RootDirectory.FullName, "Riot Games");
                    if (Directory.Exists(riotRoot))
                    {
                        AddNormalizedIfExists(found, Path.Combine(riotRoot, @"Riot Client\RiotClientServices.exe"));
                        AddNormalizedIfExists(found, Path.Combine(riotRoot, @"VALORANT\live\VALORANT.exe"));
                        AddNormalizedIfExists(found, Path.Combine(riotRoot, @"VALORANT\live\ShooterGame\Binaries\Win64\VALORANT-Win64-Shipping.exe"));
                    }
                }
            }
            catch { }
            return found;
        }

        private static void AddNormalizedIfExists(List<string> list, string rawPath)
        {
            if (string.IsNullOrWhiteSpace(rawPath)) return;
            string norm = Path.GetFullPath(rawPath.Replace('/', '\\'));
            if (File.Exists(norm) && !list.Contains(norm, StringComparer.OrdinalIgnoreCase))
            {
                string fileName = Path.GetFileName(norm).ToLowerInvariant();
                if (fileName == "vgc.exe" || fileName == "vgk.sys" || fileName == "vgtray.exe")
                {
                    return;
                }
                list.Add(norm);
            }
        }

        private void AutoDetectValorantIfConfigured()
        {
            lock (_stateLock)
            {
                foreach (LockedGameEntry g in _state.LockedGames)
                {
                    if (g.IsValorant)
                    {
                        List<string> detected = DetectValorantPaths();
                        foreach (string p in detected)
                        {
                            if (!g.ExecutablePaths.Contains(p, StringComparer.OrdinalIgnoreCase))
                            {
                                g.ExecutablePaths.Add(p);
                            }
                        }
                    }
                }
                SaveVaultUnlocked();
            }
        }

        private void EnforcerLoop()
        {
            int tickCounter = 0;
            while (_running)
            {
                try
                {
                    if (!_isDevTestMode && tickCounter % 8 == 0)
                    {
                        EnsureWatchdogAlive();
                    }

                    // Auto-poll LeetCode every ~15 seconds while locked so submitting on LeetCode unlocks 1->2->3->4->5 automatically!
                    if (tickCounter % 20 == 2)
                    {
                        bool shouldPoll = false;
                        lock (_stateLock)
                        {
                            shouldPoll = _state.StrictLockActive &&
                                         _currentEffectiveMode == "LOCKED" &&
                                         !string.IsNullOrWhiteSpace(_state.LeetCodeUsername) &&
                                         _state.DailyProblems != null &&
                                         _state.DailyProblems.Count == 5;
                        }
                        if (shouldPoll)
                        {
                            AutoSyncSubmissionsFromLeetCode();
                        }
                    }

                    EvaluateAndEnforce();
                }
                catch (Exception ex)
                {
                    Log("EnforcerLoop error: " + ex.Message);
                }

                tickCounter++;
                Thread.Sleep(750);
            }
        }

        private void EnsureWatchdogAlive()
        {
            try
            {
                using (ServiceController sc = new ServiceController("GameLockWatchdogSvc"))
                {
                    if (sc.Status == ServiceControllerStatus.Stopped || sc.Status == ServiceControllerStatus.Paused)
                    {
                        sc.Start();
                    }
                }
            }
            catch { }
        }

        private void EvaluateAndEnforce()
        {
            DateTime utcNow;
            string timeSrc;
            bool timeVerified = TrustedTimeOracle.TryGetVerifiedUtc(out utcNow, out timeSrc);
            _currentTimeSource = timeSrc;

            bool shouldAllowExecution = false;
            string nextMode = "INACTIVE";

            lock (_stateLock)
            {
                if (!_state.StrictLockActive || _state.LockedGames.Count == 0)
                {
                    nextMode = "INACTIVE_CONFIGURING";
                    shouldAllowExecution = true;
                }
                else if (!timeVerified)
                {
                    nextMode = "LOCKED_OFFLINE_TIME_UNVERIFIED";
                    shouldAllowExecution = false;
                }
                else
                {
                    DateTime istNow = TrustedTimeOracle.UtcToIst(utcNow);
                    long nowUnix = TrustedTimeOracle.ToUnixSeconds(utcNow);

                    string todayKey = TrustedTimeOracle.GetGamingDayKey(istNow);
                    bool isFreeDayToday = TrustedTimeOracle.IsFreeDay(istNow, _state.FreeDays);
                    bool hasActiveCodingUnlock = _state.UnlockedUntilUnixUtc > nowUnix;

                    // Only rotate the daily problem queue when no coding unlock is currently active,
                    // so solving problems at night won't wipe your completed queue at 5:00 AM.
                    if (_state.ActiveGamingDayKey != todayKey && !hasActiveCodingUnlock)
                    {
                        _state.ActiveGamingDayKey = todayKey;
                        _state.DailyProblems = new List<AssignedProblemState>();
                        _state.BaselineTotalSolved = -1;
                        SaveVaultUnlocked();
                    }

                    if (isFreeDayToday)
                    {
                        nextMode = "UNLOCKED_FREE_DAY";
                        shouldAllowExecution = true;
                        _state.GraceStartedUnixUtc = 0;
                        DateTime freeDayEndUtc = TrustedTimeOracle.GetTonightCutoffUtc(istNow);
                        long freeEndUnix = TrustedTimeOracle.ToUnixSeconds(freeDayEndUtc);
                        if (_state.UnlockedUntilUnixUtc < freeEndUnix)
                        {
                            _state.UnlockedUntilUnixUtc = freeEndUnix;
                            SaveVaultUnlocked();
                        }
                    }
                    else if (hasActiveCodingUnlock)
                    {
                        nextMode = "UNLOCKED_CODING_UNTIL_0500";
                        shouldAllowExecution = true;
                        _state.GraceStartedUnixUtc = 0;
                    }
                    else
                    {
                        // Never engage lock while Valorant (or another locked game) is currently open.
                        bool anyGameRunning = IsAnyLockedProcessRunningUnlocked();
                        if (anyGameRunning)
                        {
                            string loopDetail = "GAME_RUNNING";
                            ValorantMatchInspector.InspectValorantMatchState(out loopDetail);
                            _lastMatchLoopState = loopDetail;

                            if (_state.GraceStartedUnixUtc == 0)
                            {
                                _state.GraceStartedUnixUtc = nowUnix;
                                SaveVaultUnlocked();
                                Log("Locked game is currently running (" + loopDetail + "). Deferring lock until game exits.");
                            }

                            nextMode = "GRACE_WAITING_MATCH_END";
                            shouldAllowExecution = true;
                        }
                        else
                        {
                            _lastMatchLoopState = "GAME_NOT_RUNNING";
                            if (_state.UnlockedUntilUnixUtc > 0 || _state.GraceStartedUnixUtc > 0)
                            {
                                Log("Open game exited / unlock expired while closed. Engaging lock.");
                                _state.UnlockedUntilUnixUtc = 0;
                                _state.GraceStartedUnixUtc = 0;
                                SaveVaultUnlocked();
                            }
                            nextMode = "LOCKED";
                            shouldAllowExecution = false;
                        }
                    }
                }

                _currentEffectiveMode = nextMode;
                ApplyPermissionsAndProcessRulesUnlocked(shouldAllowExecution);
            }
        }

        private bool IsAnyLockedProcessRunningUnlocked()
        {
            HashSet<string> targetProcNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (LockedGameEntry g in _state.LockedGames)
            {
                foreach (string exePath in g.ExecutablePaths)
                {
                    string nameNoExt = Path.GetFileNameWithoutExtension(exePath);
                    if (string.IsNullOrEmpty(nameNoExt) ||
                        string.Equals(nameNoExt, "vgc", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(nameNoExt, "vgtray", StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }
                    // RiotClientServices.exe often remains minimized in tray after VALORANT exits.
                    if (g.IsValorant && string.Equals(nameNoExt, "RiotClientServices", StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }
                    targetProcNames.Add(nameNoExt);
                }
            }
            if (targetProcNames.Count == 0) return false;

            Process[] procs = Process.GetProcesses();
            foreach (Process p in procs)
            {
                try
                {
                    if (targetProcNames.Contains(p.ProcessName))
                    {
                        return true;
                    }
                }
                catch { }
                finally
                {
                    p.Dispose();
                }
            }
            return false;
        }

        private HashSet<string> GetLockedProcessNamesUnlocked()
        {
            HashSet<string> names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (LockedGameEntry g in _state.LockedGames)
            {
                foreach (string exePath in g.ExecutablePaths)
                {
                    string nameNoExt = Path.GetFileNameWithoutExtension(exePath);
                    if (!string.IsNullOrEmpty(nameNoExt) &&
                        !string.Equals(nameNoExt, "vgc", StringComparison.OrdinalIgnoreCase) &&
                        !string.Equals(nameNoExt, "vgtray", StringComparison.OrdinalIgnoreCase))
                    {
                        names.Add(nameNoExt);
                    }
                }
            }
            return names;
        }

        private void ApplyPermissionsAndProcessRulesUnlocked(bool allowExecution)
        {
            List<string> allPaths = new List<string>();
            foreach (LockedGameEntry g in _state.LockedGames)
            {
                foreach (string p in g.ExecutablePaths)
                {
                    if (!allPaths.Contains(p, StringComparer.OrdinalIgnoreCase))
                    {
                        allPaths.Add(p);
                    }
                }
            }

            if (allowExecution)
            {
                foreach (string exePath in allPaths)
                {
                    bool wasIfeoLocked;
                    if (!_isDevTestMode && (!_appliedIfeoLockedExes.TryGetValue(exePath, out wasIfeoLocked) || wasIfeoLocked))
                    {
                        SetIfeoDebuggerIntercept(exePath, false);
                        _appliedIfeoLockedExes[exePath] = false;
                    }

                    bool wasLocked;
                    if (!_appliedAclLockedPaths.TryGetValue(exePath, out wasLocked) || wasLocked)
                    {
                        SetExecutableDenyAcl(exePath, false);
                        _appliedAclLockedPaths[exePath] = false;
                    }
                }
            }
            else
            {
                // Never terminate already-open game processes; only intercept/block new launches.
                string promptExe = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "GameLockPrompt.exe");
                bool useIfeoPrompt = !_isDevTestMode && File.Exists(promptExe);

                foreach (string exePath in allPaths)
                {
                    if (useIfeoPrompt)
                    {
                        bool wasAclLocked;
                        if (!_appliedAclLockedPaths.TryGetValue(exePath, out wasAclLocked) || wasAclLocked)
                        {
                            SetExecutableDenyAcl(exePath, false);
                            _appliedAclLockedPaths[exePath] = false;
                        }

                        bool alreadyIfeo;
                        if (!_appliedIfeoLockedExes.TryGetValue(exePath, out alreadyIfeo) || !alreadyIfeo)
                        {
                            SetIfeoDebuggerIntercept(exePath, true);
                            _appliedIfeoLockedExes[exePath] = true;
                        }
                    }
                    else
                    {
                        bool alreadyLocked;
                        if (!_appliedAclLockedPaths.TryGetValue(exePath, out alreadyLocked) || !alreadyLocked)
                        {
                            SetExecutableDenyAcl(exePath, true);
                            _appliedAclLockedPaths[exePath] = true;
                        }
                    }
                }
            }
        }

        private void SetIfeoDebuggerIntercept(string filePath, bool enableIntercept)
        {
            try
            {
                string exeName = Path.GetFileName(filePath);
                if (string.IsNullOrWhiteSpace(exeName)) return;
                string lower = exeName.ToLowerInvariant();
                if (lower == "vgc.exe" || lower == "vgk.sys" || lower == "vgtray.exe") return;

                string subKeyPath = @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options\" + exeName;
                if (enableIntercept)
                {
                    string promptExe = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "GameLockPrompt.exe");
                    using (RegistryKey key = Registry.LocalMachine.CreateSubKey(subKeyPath, true))
                    {
                        if (key != null)
                        {
                            key.SetValue("Debugger", "\"" + promptExe + "\"", RegistryValueKind.String);
                        }
                    }
                }
                else
                {
                    using (RegistryKey key = Registry.LocalMachine.OpenSubKey(subKeyPath, true))
                    {
                        if (key != null)
                        {
                            key.DeleteValue("Debugger", false);
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                Log("IFEO update notice on " + filePath + ": " + ex.Message);
            }
        }

        private void SetExecutableDenyAcl(string filePath, bool denyExecute)
        {
            try
            {
                if (!File.Exists(filePath)) return;
                string fileName = Path.GetFileName(filePath).ToLowerInvariant();
                if (fileName == "vgc.exe" || fileName == "vgk.sys" || fileName == "vgtray.exe") return;

                SecurityIdentifier everyoneSid = new SecurityIdentifier(WellKnownSidType.WorldSid, null);
                FileSecurity fsec = File.GetAccessControl(filePath);
                FileSystemAccessRule denyRule = new FileSystemAccessRule(
                    everyoneSid,
                    FileSystemRights.ExecuteFile,
                    AccessControlType.Deny);

                if (denyExecute)
                {
                    fsec.AddAccessRule(denyRule);
                }
                else
                {
                    fsec.RemoveAccessRuleSpecific(denyRule);
                    fsec.RemoveAccessRuleAll(new FileSystemAccessRule(everyoneSid, FileSystemRights.FullControl, AccessControlType.Deny));
                }

                File.SetAccessControl(filePath, fsec);
            }
            catch (Exception ex)
            {
                Log("ACL update notice on " + filePath + ": " + ex.Message);
            }
        }

        public void HardenServiceDaclIfSystem()
        {
            if (_isDevTestMode) return;
            try
            {
                string sddl = "D:(D;;WP;;;BA)(D;;WP;;;IU)(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;CCDCLCSWRPLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)";
                RunScCommand("sdset GameLockCoreSvc " + sddl);
                RunScCommand("sdset GameLockWatchdogSvc " + sddl);
            }
            catch (Exception ex)
            {
                Log("SDDL harden notice: " + ex.Message);
            }
        }

        private static void RunScCommand(string args)
        {
            ProcessStartInfo psi = new ProcessStartInfo("sc.exe", args);
            psi.CreateNoWindow = true;
            psi.UseShellExecute = false;
            using (Process p = Process.Start(psi))
            {
                if (p != null) p.WaitForExit(3000);
            }
        }

        private void IpcServerLoop()
        {
            try
            {
                _ipcServer = new HttpListener();
                _ipcServer.Prefixes.Add(string.Format("http://127.0.0.1:{0}/", _ipcPort));
                _ipcServer.Start();

                while (_running)
                {
                    HttpListenerContext ctx = _ipcServer.GetContext();
                    ThreadPool.QueueUserWorkItem(delegate(object state)
                    {
                        HandleIpcRequest((HttpListenerContext)state);
                    }, ctx);
                }
            }
            catch (Exception ex)
            {
                if (_running)
                {
                    Log("IPC server error: " + ex.Message);
                }
            }
        }

        private void HandleIpcRequest(HttpListenerContext ctx)
        {
            JavaScriptSerializer jss = new JavaScriptSerializer();
            jss.MaxJsonLength = 8 * 1024 * 1024;

            ctx.Response.Headers["Access-Control-Allow-Origin"] = "*";
            ctx.Response.Headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
            ctx.Response.Headers["Access-Control-Allow-Headers"] = "Content-Type";

            if (ctx.Request.HttpMethod == "OPTIONS")
            {
                ctx.Response.StatusCode = 200;
                ctx.Response.Close();
                return;
            }

            string path = ctx.Request.Url.AbsolutePath.ToLowerInvariant();
            string body = "";
            if (ctx.Request.HasEntityBody)
            {
                using (StreamReader sr = new StreamReader(ctx.Request.InputStream, Encoding.UTF8))
                {
                    body = sr.ReadToEnd();
                }
            }

            object responsePayload = null;
            int statusCode = 200;

            try
            {
                if (path == "/api/status")
                {
                    responsePayload = BuildStatusResponse();
                }
                else if (path == "/api/detect-valorant")
                {
                    Dictionary<string, object> res = new Dictionary<string, object>();
                    res["ok"] = true;
                    res["paths"] = DetectValorantPaths();
                    responsePayload = res;
                }
                else if (path == "/api/configure" && ctx.Request.HttpMethod == "POST")
                {
                    responsePayload = HandleConfigure(jss.Deserialize<Dictionary<string, object>>(body));
                }
                else if (path == "/api/add-game" && ctx.Request.HttpMethod == "POST")
                {
                    responsePayload = HandleAddGame(jss.Deserialize<Dictionary<string, object>>(body));
                }
                else if (path == "/api/remove-game" && ctx.Request.HttpMethod == "POST")
                {
                    responsePayload = HandleRemoveGame(jss.Deserialize<Dictionary<string, object>>(body));
                }
                else if (path == "/api/activate-strict-lock" && ctx.Request.HttpMethod == "POST")
                {
                    responsePayload = HandleActivateStrictLock();
                }
                else if (path == "/api/register-daily-queue" && ctx.Request.HttpMethod == "POST")
                {
                    responsePayload = HandleRegisterDailyQueue(jss.Deserialize<Dictionary<string, object>>(body));
                }
                else if (path == "/api/start-problem" && ctx.Request.HttpMethod == "POST")
                {
                    responsePayload = HandleStartProblem(jss.Deserialize<Dictionary<string, object>>(body));
                }
                else if (path == "/api/verify-problem" && ctx.Request.HttpMethod == "POST")
                {
                    responsePayload = HandleVerifyProblem(jss.Deserialize<Dictionary<string, object>>(body));
                }
                else if (path == "/api/report-video-progress" && ctx.Request.HttpMethod == "POST")
                {
                    responsePayload = HandleReportVideoProgress(jss.Deserialize<Dictionary<string, object>>(body));
                }
                else if (path == "/api/sync-submissions" && ctx.Request.HttpMethod == "POST")
                {
                    responsePayload = AutoSyncSubmissionsFromLeetCode();
                }
                else if (path == "/api/notify-intercept" && ctx.Request.HttpMethod == "POST")
                {
                    Dictionary<string, object> d = jss.Deserialize<Dictionary<string, object>>(body);
                    string procName = (d != null && d.ContainsKey("processName") && d["processName"] != null)
                        ? d["processName"].ToString()
                        : "VALORANT";
                    lock (_stateLock)
                    {
                        _state.LastInterceptUnixUtc = TrustedTimeOracle.ToUnixSeconds(TrustedTimeOracle.GetBestKnownUtcFast());
                        _state.LastBlockedProcessName = procName;
                        SaveVaultUnlocked();
                    }
                    Dictionary<string, object> ok = new Dictionary<string, object>();
                    ok["ok"] = true;
                    responsePayload = ok;
                }
                else if (path == "/api/dev-reset" && ctx.Request.HttpMethod == "POST")
                {
                    if (!_isDevTestMode)
                    {
                        statusCode = 403;
                        responsePayload = ErrorObj("FORBIDDEN in production strict mode.");
                    }
                    else
                    {
                        lock (_stateLock)
                        {
                            ApplyPermissionsAndProcessRulesUnlocked(true);
                            _state = new VaultState();
                            if (_isDevTestMode) _state.RequireVideoWatch = false;
                            SaveVaultUnlocked();
                        }
                        Dictionary<string, object> ok = new Dictionary<string, object>();
                        ok["ok"] = true;
                        responsePayload = ok;
                    }
                }
                else if (path == "/api/dev-set-unlock-seconds" && ctx.Request.HttpMethod == "POST")
                {
                    if (!_isDevTestMode)
                    {
                        statusCode = 403;
                        responsePayload = ErrorObj("FORBIDDEN in production strict mode.");
                    }
                    else
                    {
                        Dictionary<string, object> d = jss.Deserialize<Dictionary<string, object>>(body);
                        int secs = d != null && d.ContainsKey("seconds") ? Convert.ToInt32(d["seconds"]) : 5;
                        DateTime utcNow;
                        string src;
                        TrustedTimeOracle.TryGetVerifiedUtc(out utcNow, out src);
                        lock (_stateLock)
                        {
                            _state.UnlockedUntilUnixUtc = TrustedTimeOracle.ToUnixSeconds(utcNow) + secs;
                            _state.GraceStartedUnixUtc = 0;
                            SaveVaultUnlocked();
                        }
                        EvaluateAndEnforce();
                        Dictionary<string, object> ok = new Dictionary<string, object>();
                        ok["ok"] = true;
                        responsePayload = ok;
                    }
                }
                else
                {
                    statusCode = 404;
                    responsePayload = ErrorObj("Unknown endpoint: " + path);
                }
            }
            catch (Exception ex)
            {
                statusCode = 500;
                responsePayload = ErrorObj(ex.Message);
            }

            try
            {
                string outJson = jss.Serialize(responsePayload);
                byte[] outBytes = Encoding.UTF8.GetBytes(outJson);
                ctx.Response.StatusCode = statusCode;
                ctx.Response.ContentType = "application/json; charset=utf-8";
                ctx.Response.ContentLength64 = outBytes.Length;
                ctx.Response.OutputStream.Write(outBytes, 0, outBytes.Length);
                ctx.Response.Close();
            }
            catch { }
        }

        private static Dictionary<string, object> ErrorObj(string msg)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["ok"] = false;
            d["error"] = msg;
            return d;
        }

        private Dictionary<string, object> BuildStatusResponse()
        {
            DateTime utcNow;
            string src;
            bool verified = TrustedTimeOracle.TryGetVerifiedUtc(out utcNow, out src);
            DateTime istNow = verified ? TrustedTimeOracle.UtcToIst(utcNow) : DateTime.MinValue;

            lock (_stateLock)
            {
                int solvedTodayCount = 0;
                foreach (AssignedProblemState p in _state.DailyProblems)
                {
                    if (IsProblemCompletedUnlocked(p))
                    {
                        solvedTodayCount++;
                    }
                }

                bool isFreeDay = verified && TrustedTimeOracle.IsFreeDay(istNow, _state.FreeDays);
                bool canCustomize = CanCustomizeUnlocked(utcNow, verified);
                int effectiveTarget = GetEffectiveDailyTargetUnlocked();

                Dictionary<string, object> res = new Dictionary<string, object>();
                res["ok"] = true;
                res["mode"] = _currentEffectiveMode;
                res["strictLockActive"] = _state.StrictLockActive;
                res["canCustomize"] = canCustomize;
                res["timeVerified"] = verified;
                res["timeSource"] = _currentTimeSource;
                res["istNowIso"] = verified ? istNow.ToString("yyyy-MM-dd HH:mm:ss") : "UNVERIFIED";
                res["serverNowUnixUtc"] = verified ? TrustedTimeOracle.ToUnixSeconds(utcNow) : 0;
                res["graceStartedUnixUtc"] = _state.GraceStartedUnixUtc;
                res["dayOfWeek"] = verified ? istNow.DayOfWeek.ToString() : "UNKNOWN";
                res["isSaturday"] = isFreeDay;
                res["isFreeDay"] = isFreeDay;
                res["freeDays"] = _state.FreeDays ?? new List<string> { "Saturday" };
                res["isAfterCutoffCurfew"] = verified && TrustedTimeOracle.IsInAfterCutoffCurfew(istNow);
                res["gamingDayKey"] = _state.ActiveGamingDayKey;
                res["leetCodeUsername"] = _state.LeetCodeUsername;
                res["cloudJudgeUrl"] = _state.CloudJudgeUrl;
                res["lockedGames"] = _state.LockedGames;
                res["dailyProblems"] = _state.DailyProblems;
                res["solvedTodayCount"] = solvedTodayCount;
                res["dailyTarget"] = effectiveTarget;
                res["unlockDurationHours"] = _state.UnlockDurationHours;
                res["requireVideoWatch"] = _state.RequireVideoWatch;
                res["requiredVideoSeconds"] = _state.RequiredVideoSeconds;
                res["pasteMode"] = string.IsNullOrEmpty(_state.PasteMode) ? "internal_only" : _state.PasteMode;
                res["selectedTopics"] = _state.SelectedTopics ?? new List<string>();
                res["mixMode"] = string.IsNullOrEmpty(_state.MixMode) ? "mixed" : _state.MixMode;
                res["blockSolutionsTabs"] = _state.BlockSolutionsTabs;
                res["unlockedUntilUnixUtc"] = _state.UnlockedUntilUnixUtc;
                res["unlockedUntilIst"] = _state.UnlockedUntilUnixUtc > 0
                    ? TrustedTimeOracle.UtcToIst(TrustedTimeOracle.FromUnixSeconds(_state.UnlockedUntilUnixUtc)).ToString("yyyy-MM-dd hh:mm tt")
                    : "";
                res["lastMatchLoopState"] = _lastMatchLoopState;
                res["lastInterceptUnixUtc"] = _state.LastInterceptUnixUtc;
                res["lastBlockedProcessName"] = _state.LastBlockedProcessName;
                res["uiExecutablePath"] = _state.UiExecutablePath;
                res["solvedSlugDates"] = _state.SolvedSlugDates;
                return res;
            }
        }

        private int GetEffectiveDailyTargetUnlocked()
        {
            if (_state.DailyTarget < 1 || _state.DailyTarget > 10) return 5;
            return _state.DailyTarget;
        }

        private bool IsProblemCompletedUnlocked(AssignedProblemState p)
        {
            if (p == null) return false;
            bool codeOk = p.KeystrokeProofOk && p.VivaPassed && p.LeetCodeAcceptedOk;
            if (!codeOk) return false;
            if (_state.RequireVideoWatch && !p.VideoWatchedOk) return false;
            return true;
        }

        private bool CanCustomizeUnlocked(DateTime utcNow, bool timeVerified)
        {
            if (!_state.StrictLockActive || _state.LockedGames.Count == 0)
            {
                return true;
            }
            if (!timeVerified)
            {
                return false;
            }
            DateTime istNow = TrustedTimeOracle.UtcToIst(utcNow);
            long nowUnix = TrustedTimeOracle.ToUnixSeconds(utcNow);
            if (TrustedTimeOracle.IsFreeDay(istNow, _state.FreeDays))
            {
                return true;
            }
            if (_state.UnlockedUntilUnixUtc > nowUnix)
            {
                return true;
            }
            return false;
        }

        private Dictionary<string, object> HandleConfigure(Dictionary<string, object> req)
        {
            if (req == null) return ErrorObj("Empty request.");
            DateTime utcNow;
            string src;
            bool verified = TrustedTimeOracle.TryGetVerifiedUtc(out utcNow, out src);
            bool needReEval = false;

            lock (_stateLock)
            {
                if (req.ContainsKey("freeDays") && req["freeDays"] is System.Collections.ArrayList)
                {
                    if (!CanCustomizeUnlocked(utcNow, verified))
                    {
                        return ErrorObj("Free days can only be changed when GameLock is unlocked.");
                    }

                    string[] validDays = new string[] { "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday" };
                    List<string> updatedDays = new List<string>();
                    foreach (object item in (System.Collections.ArrayList)req["freeDays"])
                    {
                        if (item == null) continue;
                        string raw = item.ToString().Trim();
                        string matched = validDays.FirstOrDefault(d => string.Equals(d, raw, StringComparison.OrdinalIgnoreCase));
                        if (matched != null && !updatedDays.Contains(matched, StringComparer.OrdinalIgnoreCase))
                        {
                            updatedDays.Add(matched);
                        }
                    }
                    _state.FreeDays = updatedDays;
                    needReEval = true;
                }

                bool hasRuleChange = req.ContainsKey("dailyTarget") || req.ContainsKey("unlockDurationHours") ||
                    req.ContainsKey("requireVideoWatch") || req.ContainsKey("requiredVideoSeconds") ||
                    req.ContainsKey("pasteMode") || req.ContainsKey("selectedTopics") ||
                    req.ContainsKey("mixMode") || req.ContainsKey("blockSolutionsTabs");

                if (hasRuleChange)
                {
                    if (!CanCustomizeUnlocked(utcNow, verified))
                    {
                        return ErrorObj("Settings can only be changed when GameLock is unlocked.");
                    }

                    bool queueSettingsChanged = false;
                    if (req.ContainsKey("dailyTarget") && req["dailyTarget"] != null)
                    {
                        int dt = Convert.ToInt32(req["dailyTarget"]);
                        if (dt < 1) dt = 1;
                        if (dt > 10) dt = 10;
                        if (_state.DailyTarget != dt)
                        {
                            _state.DailyTarget = dt;
                            queueSettingsChanged = true;
                        }
                    }

                    if (req.ContainsKey("unlockDurationHours") && req["unlockDurationHours"] != null)
                    {
                        int hrs = Convert.ToInt32(req["unlockDurationHours"]);
                        if (hrs < 0) hrs = 0;
                        if (hrs > 48) hrs = 48;
                        _state.UnlockDurationHours = hrs;
                    }

                    if (req.ContainsKey("requireVideoWatch") && req["requireVideoWatch"] != null)
                    {
                        _state.RequireVideoWatch = Convert.ToBoolean(req["requireVideoWatch"]);
                    }

                    if (req.ContainsKey("requiredVideoSeconds") && req["requiredVideoSeconds"] != null)
                    {
                        int secs = Convert.ToInt32(req["requiredVideoSeconds"]);
                        if (secs < 30) secs = 30;
                        if (secs > 1800) secs = 1800;
                        _state.RequiredVideoSeconds = secs;
                    }

                    if (req.ContainsKey("pasteMode") && req["pasteMode"] != null)
                    {
                        string pm = req["pasteMode"].ToString().Trim().ToLowerInvariant();
                        if (pm == "internal_only" || pm == "allow_all" || pm == "block_all")
                        {
                            _state.PasteMode = pm;
                        }
                    }

                    if (req.ContainsKey("selectedTopics") && req["selectedTopics"] is System.Collections.ArrayList)
                    {
                        List<string> topics = new List<string>();
                        foreach (object item in (System.Collections.ArrayList)req["selectedTopics"])
                        {
                            if (item == null) continue;
                            string t = item.ToString().Trim();
                            if (!string.IsNullOrEmpty(t) && !topics.Contains(t, StringComparer.OrdinalIgnoreCase))
                            {
                                topics.Add(t);
                            }
                        }
                        _state.SelectedTopics = topics;
                        queueSettingsChanged = true;
                    }

                    if (req.ContainsKey("mixMode") && req["mixMode"] != null)
                    {
                        string mm = req["mixMode"].ToString().Trim().ToLowerInvariant();
                        if (mm == "mixed" || mm == "sequential")
                        {
                            if (_state.MixMode != mm)
                            {
                                _state.MixMode = mm;
                                queueSettingsChanged = true;
                            }
                        }
                    }

                    if (req.ContainsKey("blockSolutionsTabs") && req["blockSolutionsTabs"] != null)
                    {
                        _state.BlockSolutionsTabs = Convert.ToBoolean(req["blockSolutionsTabs"]);
                    }

                    if (queueSettingsChanged)
                    {
                        // Reset daily queue so new count/topics apply on next sync
                        _state.DailyProblems = new List<AssignedProblemState>();
                    }
                    needReEval = true;
                }

                if (req.ContainsKey("leetCodeUsername") && req["leetCodeUsername"] != null)
                {
                    string newUser = req["leetCodeUsername"].ToString().Trim();
                    bool verifiedByLogin = req.ContainsKey("verifiedByArenaLogin") && Convert.ToBoolean(req["verifiedByArenaLogin"]);

                    if (!string.IsNullOrEmpty(newUser))
                    {
                        if (_state.StrictLockActive && !string.IsNullOrEmpty(_state.LeetCodeUsername) &&
                            !string.Equals(_state.LeetCodeUsername, newUser, StringComparison.OrdinalIgnoreCase))
                        {
                            // Allow one-time correction ONLY if previous value was an unverified manual entry
                            // and the new username comes from an authenticated LeetCode login inside the Arena
                            if (!_state.IsUsernameVerifiedByLogin && verifiedByLogin)
                            {
                                _state.LeetCodeUsername = newUser;
                                _state.IsUsernameVerifiedByLogin = true;
                            }
                            else
                            {
                                return ErrorObj("Account cannot be changed while lock is active.");
                            }
                        }
                        else
                        {
                            _state.LeetCodeUsername = newUser;
                            if (verifiedByLogin)
                            {
                                _state.IsUsernameVerifiedByLogin = true;
                            }
                        }
                    }
                }

                if (req.ContainsKey("cloudJudgeUrl") && req["cloudJudgeUrl"] != null && !_state.StrictLockActive)
                {
                    _state.CloudJudgeUrl = req["cloudJudgeUrl"].ToString().Trim();
                }

                if (req.ContainsKey("uiExecutablePath") && req["uiExecutablePath"] != null)
                {
                    string uiPath = req["uiExecutablePath"].ToString().Trim();
                    if (File.Exists(uiPath))
                    {
                        _state.UiExecutablePath = uiPath;
                    }
                }

                SaveVaultUnlocked();
            }

            if (needReEval)
            {
                EvaluateAndEnforce();
            }

            Dictionary<string, object> ok = new Dictionary<string, object>();
            ok["ok"] = true;
            return ok;
        }

        private Dictionary<string, object> HandleAddGame(Dictionary<string, object> req)
        {
            if (req == null) return ErrorObj("Empty request.");
            string name = req.ContainsKey("name") && req["name"] != null ? req["name"].ToString().Trim() : "Game";
            bool isValorant = req.ContainsKey("isValorant") && Convert.ToBoolean(req["isValorant"]);
            List<string> paths = new List<string>();

            if (isValorant)
            {
                paths.AddRange(DetectValorantPaths());
            }

            if (req.ContainsKey("executablePaths") && req["executablePaths"] is System.Collections.ArrayList)
            {
                foreach (object item in (System.Collections.ArrayList)req["executablePaths"])
                {
                    if (item != null)
                    {
                        string p = item.ToString().Trim();
                        if (Directory.Exists(p))
                        {
                            foreach (string exe in Directory.GetFiles(p, "*.exe", SearchOption.AllDirectories))
                            {
                                AddNormalizedIfExists(paths, exe);
                            }
                        }
                        else
                        {
                            AddNormalizedIfExists(paths, p);
                        }
                    }
                }
            }

            if (paths.Count == 0)
            {
                return ErrorObj("No game executable found at the selected path.");
            }

            lock (_stateLock)
            {
                LockedGameEntry existing = _state.LockedGames.FirstOrDefault(g =>
                    (isValorant && g.IsValorant) || string.Equals(g.Name, name, StringComparison.OrdinalIgnoreCase));

                if (existing != null)
                {
                    foreach (string p in paths)
                    {
                        if (!existing.ExecutablePaths.Contains(p, StringComparer.OrdinalIgnoreCase))
                        {
                            existing.ExecutablePaths.Add(p);
                        }
                    }
                }
                else
                {
                    LockedGameEntry entry = new LockedGameEntry();
                    entry.Id = Guid.NewGuid().ToString("N");
                    entry.Name = name;
                    entry.IsValorant = isValorant;
                    entry.ExecutablePaths = paths;
                    entry.AddedAtIso = TrustedTimeOracle.GetBestKnownUtcFast().ToString("o");
                    _state.LockedGames.Add(entry);
                }

                SaveVaultUnlocked();
            }

            Dictionary<string, object> res = new Dictionary<string, object>();
            res["ok"] = true;
            res["lockedPathCount"] = paths.Count;
            return res;
        }

        private Dictionary<string, object> HandleRemoveGame(Dictionary<string, object> req)
        {
            if (req == null) return ErrorObj("Empty request.");
            string id = req.ContainsKey("id") && req["id"] != null ? req["id"].ToString().Trim() : "";
            string name = req.ContainsKey("name") && req["name"] != null ? req["name"].ToString().Trim() : "";

            if (string.IsNullOrEmpty(id) && string.IsNullOrEmpty(name))
            {
                return ErrorObj("Specify game id or name to remove.");
            }

            DateTime utcNow;
            string src;
            bool verified = TrustedTimeOracle.TryGetVerifiedUtc(out utcNow, out src);

            lock (_stateLock)
            {
                if (!CanCustomizeUnlocked(utcNow, verified))
                {
                    return ErrorObj("Games can only be removed when GameLock is unlocked.");
                }

                LockedGameEntry target = _state.LockedGames.FirstOrDefault(g =>
                    (!string.IsNullOrEmpty(id) && string.Equals(g.Id, id, StringComparison.OrdinalIgnoreCase)) ||
                    (!string.IsNullOrEmpty(name) && string.Equals(g.Name, name, StringComparison.OrdinalIgnoreCase)));

                if (target == null)
                {
                    return ErrorObj("Game not found.");
                }

                foreach (string exePath in target.ExecutablePaths)
                {
                    if (!_isDevTestMode)
                    {
                        SetIfeoDebuggerIntercept(exePath, false);
                    }
                    _appliedIfeoLockedExes[exePath] = false;
                    SetExecutableDenyAcl(exePath, false);
                    _appliedAclLockedPaths[exePath] = false;
                }

                _state.LockedGames.Remove(target);
                SaveVaultUnlocked();
                Log("Removed game from GameLock: " + target.Name);
            }

            EvaluateAndEnforce();

            Dictionary<string, object> res = new Dictionary<string, object>();
            res["ok"] = true;
            return res;
        }

        private Dictionary<string, object> HandleActivateStrictLock()
        {
            lock (_stateLock)
            {
                if (_state.LockedGames.Count == 0)
                {
                    return ErrorObj("Add at least one game first.");
                }
                if (string.IsNullOrWhiteSpace(_state.LeetCodeUsername))
                {
                    return ErrorObj("Set your LeetCode username first.");
                }

                _state.StrictLockActive = true;
                SaveVaultUnlocked();
            }

            HardenServiceDaclIfSystem();
            EvaluateAndEnforce();

            Dictionary<string, object> ok = new Dictionary<string, object>();
            ok["ok"] = true;
            ok["message"] = "Lock enabled.";
            return ok;
        }

        private Dictionary<string, object> HandleRegisterDailyQueue(Dictionary<string, object> req)
        {
            if (req == null || !req.ContainsKey("problems")) return ErrorObj("Missing problems list.");

            DateTime utcNow;
            string src;
            if (!TrustedTimeOracle.TryGetVerifiedUtc(out utcNow, out src))
            {
                return ErrorObj("Network time unavailable.");
            }

            DateTime istNow = TrustedTimeOracle.UtcToIst(utcNow);
            string todayKey = TrustedTimeOracle.GetGamingDayKey(istNow);

            lock (_stateLock)
            {
                int targetCount = GetEffectiveDailyTargetUnlocked();
                bool forceRebuild = req.ContainsKey("forceRebuild") && Convert.ToBoolean(req["forceRebuild"]) && CanCustomizeUnlocked(utcNow, true);

                if (!forceRebuild && _state.ActiveGamingDayKey == todayKey && _state.DailyProblems != null && _state.DailyProblems.Count == targetCount)
                {
                    Dictionary<string, object> already = new Dictionary<string, object>();
                    already["ok"] = true;
                    already["alreadyLockedQueue"] = true;
                    already["dailyProblems"] = _state.DailyProblems;
                    return already;
                }

                System.Collections.ArrayList arr = req["problems"] as System.Collections.ArrayList;
                if (arr == null || arr.Count != targetCount)
                {
                    return ErrorObj("Queue must contain " + targetCount + " problems.");
                }

                List<AssignedProblemState> list = new List<AssignedProblemState>();
                foreach (object item in arr)
                {
                    Dictionary<string, object> d = item as Dictionary<string, object>;
                    if (d == null) continue;
                    AssignedProblemState ps = new AssignedProblemState();
                    ps.TitleSlug = d["titleSlug"].ToString();
                    ps.Title = d["title"].ToString();
                    ps.Difficulty = d.ContainsKey("difficulty") ? d["difficulty"].ToString() : "Medium";
                    ps.Category = d.ContainsKey("category") ? d["category"].ToString() : "DSA";
                    ps.IsRevision = d.ContainsKey("isRevision") && Convert.ToBoolean(d["isRevision"]);
                    list.Add(ps);
                }

                if (list.Count != targetCount) return ErrorObj("Invalid problem entries.");

                _state.ActiveGamingDayKey = todayKey;
                _state.DailyProblems = list;
                SaveVaultUnlocked();

                Dictionary<string, object> res = new Dictionary<string, object>();
                res["ok"] = true;
                res["dailyProblems"] = _state.DailyProblems;
                return res;
            }
        }

        private Dictionary<string, object> HandleStartProblem(Dictionary<string, object> req)
        {
            if (req == null || !req.ContainsKey("titleSlug")) return ErrorObj("Missing titleSlug.");
            string slug = req["titleSlug"].ToString();

            DateTime utcNow;
            string src;
            if (!TrustedTimeOracle.TryGetVerifiedUtc(out utcNow, out src))
            {
                return ErrorObj("Network time unavailable.");
            }
            long nowUnix = TrustedTimeOracle.ToUnixSeconds(utcNow);

            lock (_stateLock)
            {
                AssignedProblemState target = _state.DailyProblems.FirstOrDefault(p =>
                    string.Equals(p.TitleSlug, slug, StringComparison.OrdinalIgnoreCase));
                if (target == null)
                {
                    return ErrorObj("Problem is not in today's set.");
                }

                if (target.ArenaStartedUnix == 0)
                {
                    target.ArenaStartedUnix = nowUnix;
                    SaveVaultUnlocked();
                }

                Dictionary<string, object> ok = new Dictionary<string, object>();
                ok["ok"] = true;
                ok["arenaStartedUnix"] = target.ArenaStartedUnix;
                return ok;
            }
        }

        private Dictionary<string, object> HandleVerifyProblem(Dictionary<string, object> req)
        {
            if (req == null || !req.ContainsKey("titleSlug")) return ErrorObj("Missing titleSlug.");

            string slug = req["titleSlug"].ToString();
            int keystrokes = req.ContainsKey("authenticKeystrokes") ? Convert.ToInt32(req["authenticKeystrokes"]) : 0;
            int uniqueTokens = req.ContainsKey("uniqueTokenCount") ? Convert.ToInt32(req["uniqueTokenCount"]) : 0;
            int activeSeconds = req.ContainsKey("activeCodingSeconds") ? Convert.ToInt32(req["activeCodingSeconds"]) : 0;
            int pasteBlocked = req.ContainsKey("blockedPasteCount") ? Convert.ToInt32(req["blockedPasteCount"]) : 0;
            bool vivaPassed = req.ContainsKey("vivaPassed") && Convert.ToBoolean(req["vivaPassed"]);

            if (keystrokes < 65 || uniqueTokens < 12)
            {
                return ErrorObj(string.Format(
                    "Type the solution inside Practice ({0}/65 keys, {1}/12 tokens).",
                    keystrokes, uniqueTokens));
            }

            if (activeSeconds < 90)
            {
                return ErrorObj(string.Format(
                    "Active coding time too short ({0}s / 90s).",
                    activeSeconds));
            }

            if (!vivaPassed)
            {
                return ErrorObj("Complete the quick check first.");
            }

            DateTime utcNow;
            string src;
            if (!TrustedTimeOracle.TryGetVerifiedUtc(out utcNow, out src))
            {
                return ErrorObj("Network time unavailable.");
            }
            DateTime istNow = TrustedTimeOracle.UtcToIst(utcNow);
            long nowUnix = TrustedTimeOracle.ToUnixSeconds(utcNow);

            string username;
            long startedUnix;
            lock (_stateLock)
            {
                username = _state.LeetCodeUsername;
                AssignedProblemState ps = _state.DailyProblems.FirstOrDefault(p =>
                    string.Equals(p.TitleSlug, slug, StringComparison.OrdinalIgnoreCase));
                if (ps == null) return ErrorObj("Problem is not in today's set.");
                startedUnix = ps.ArenaStartedUnix > 0 ? ps.ArenaStartedUnix : (nowUnix - 3600);
            }

            int totalSolved;
            List<Dictionary<string, string>> recentAc;
            string lcError;
            if (!LeetCodeServerVerifier.FetchUserStatsAndRecentAc(username, out totalSolved, out recentAc, out lcError))
            {
                return ErrorObj("LeetCode check failed: " + lcError);
            }

            Dictionary<string, string> matchingSub = null;
            foreach (Dictionary<string, string> sub in recentAc)
            {
                if (string.Equals(sub["titleSlug"], slug, StringComparison.OrdinalIgnoreCase))
                {
                    long subTs = 0;
                    long.TryParse(sub["timestamp"], out subTs);
                    if (subTs >= (startedUnix - 120))
                    {
                        matchingSub = sub;
                        break;
                    }
                }
            }

            if (matchingSub == null)
            {
                return ErrorObj("No recent Accepted submission found for '" + slug + "'.");
            }

            lock (_stateLock)
            {
                AssignedProblemState target = _state.DailyProblems.FirstOrDefault(p =>
                    string.Equals(p.TitleSlug, slug, StringComparison.OrdinalIgnoreCase));
                if (target == null) return ErrorObj("Problem state missing.");

                target.AuthenticKeystrokes = keystrokes;
                target.UniqueTokenCount = uniqueTokens;
                target.ActiveCodingSeconds = activeSeconds;
                target.BlockedPasteCount = pasteBlocked;
                target.KeystrokeProofOk = true;
                target.VivaPassed = true;
                target.LeetCodeAcceptedOk = true;
                target.VerifiedSubmissionId = matchingSub["id"];
                target.CompletedAtUnix = nowUnix;

                _state.SolvedSlugDates[slug] = istNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

                int targetCount = GetEffectiveDailyTargetUnlocked();
                int doneCount = _state.DailyProblems.Count(p => IsProblemCompletedUnlocked(p));
                bool unlockedNow = false;

                if (doneCount >= targetCount)
                {
                    DateTime cutoffUtc = TrustedTimeOracle.ComputeCodingUnlockUntilUtc(utcNow, istNow, _state.UnlockDurationHours);
                    _state.UnlockedUntilUnixUtc = TrustedTimeOracle.ToUnixSeconds(cutoffUtc);
                    _state.GraceStartedUnixUtc = 0;
                    unlockedNow = true;
                    Log("ALL " + targetCount + "/" + targetCount + " DSA PROBLEMS VERIFIED! Unlocking games until " + TrustedTimeOracle.UtcToIst(cutoffUtc).ToString("yyyy-MM-dd hh:mm tt") + " IST.");
                }

                SaveVaultUnlocked();
                EvaluateAndEnforce();

                Dictionary<string, object> res = new Dictionary<string, object>();
                res["ok"] = true;
                res["solvedTodayCount"] = doneCount;
                res["dailyTarget"] = targetCount;
                res["unlockedNow"] = unlockedNow;
                res["unlockedUntilUnixUtc"] = _state.UnlockedUntilUnixUtc;
                return res;
            }
        }

        private Dictionary<string, object> HandleReportVideoProgress(Dictionary<string, object> req)
        {
            if (req == null || !req.ContainsKey("titleSlug")) return ErrorObj("Missing titleSlug.");
            string slug = req["titleSlug"].ToString().Trim();
            int watchedSeconds = req.ContainsKey("watchedSeconds") && req["watchedSeconds"] != null
                ? Convert.ToInt32(req["watchedSeconds"])
                : 0;
            bool completedFlag = req.ContainsKey("completed") && req["completed"] != null && Convert.ToBoolean(req["completed"]);

            DateTime utcNow;
            string src;
            if (!TrustedTimeOracle.TryGetVerifiedUtc(out utcNow, out src))
            {
                return ErrorObj("Network time unavailable.");
            }
            DateTime istNow = TrustedTimeOracle.UtcToIst(utcNow);
            long nowUnix = TrustedTimeOracle.ToUnixSeconds(utcNow);

            lock (_stateLock)
            {
                AssignedProblemState target = _state.DailyProblems.FirstOrDefault(p =>
                    string.Equals(p.TitleSlug, slug, StringComparison.OrdinalIgnoreCase));
                if (target == null) return ErrorObj("Problem not in today's queue.");

                if (watchedSeconds > target.VideoWatchedSeconds)
                {
                    target.VideoWatchedSeconds = watchedSeconds;
                }

                int requiredSecs = _state.RequiredVideoSeconds > 0 ? _state.RequiredVideoSeconds : 300;
                if (completedFlag || target.VideoWatchedSeconds >= requiredSecs)
                {
                    target.VideoWatchedOk = true;
                }

                int targetCount = GetEffectiveDailyTargetUnlocked();
                int doneCount = _state.DailyProblems.Count(p => IsProblemCompletedUnlocked(p));
                bool unlockedNow = false;

                if (doneCount >= targetCount && _state.UnlockedUntilUnixUtc <= nowUnix)
                {
                    DateTime cutoffUtc = TrustedTimeOracle.ComputeCodingUnlockUntilUtc(utcNow, istNow, _state.UnlockDurationHours);
                    _state.UnlockedUntilUnixUtc = TrustedTimeOracle.ToUnixSeconds(cutoffUtc);
                    _state.GraceStartedUnixUtc = 0;
                    unlockedNow = true;
                    Log("ALL " + targetCount + "/" + targetCount + " DSA PROBLEMS + VIDEOS VERIFIED! Unlocking games.");
                }

                SaveVaultUnlocked();
                if (unlockedNow)
                {
                    EvaluateAndEnforce();
                }

                Dictionary<string, object> res = new Dictionary<string, object>();
                res["ok"] = true;
                res["videoWatchedSeconds"] = target.VideoWatchedSeconds;
                res["videoWatchedOk"] = target.VideoWatchedOk;
                res["solvedTodayCount"] = doneCount;
                res["dailyTarget"] = targetCount;
                res["unlockedNow"] = unlockedNow;
                return res;
            }
        }

        public Dictionary<string, object> AutoSyncSubmissionsFromLeetCode()
        {
            DateTime utcNow;
            string src;
            if (!TrustedTimeOracle.TryGetVerifiedUtc(out utcNow, out src))
            {
                return ErrorObj("Network time unavailable.");
            }

            DateTime istNow = TrustedTimeOracle.UtcToIst(utcNow);
            long nowUnix = TrustedTimeOracle.ToUnixSeconds(utcNow);
            long dayStartUnix = TrustedTimeOracle.ToUnixSeconds(TrustedTimeOracle.GetGamingDayStartUtc(istNow));

            string username;
            lock (_stateLock)
            {
                username = _state.LeetCodeUsername;
                if (string.IsNullOrWhiteSpace(username) || _state.DailyProblems == null || _state.DailyProblems.Count == 0)
                {
                    Dictionary<string, object> empty = new Dictionary<string, object>();
                    empty["ok"] = true;
                    empty["solvedTodayCount"] = 0;
                    empty["unlockedNow"] = false;
                    return empty;
                }
            }

            int totalSolved;
            List<Dictionary<string, string>> recentAc;
            string lcError;
            if (!LeetCodeServerVerifier.FetchUserStatsAndRecentAc(username, out totalSolved, out recentAc, out lcError))
            {
                return ErrorObj(lcError);
            }

            lock (_stateLock)
            {
                int targetCount = GetEffectiveDailyTargetUnlocked();
                int prevDone = _state.DailyProblems.Count(p => IsProblemCompletedUnlocked(p));
                bool changed = false;

                foreach (AssignedProblemState prob in _state.DailyProblems)
                {
                    if (prob.LeetCodeAcceptedOk && prob.KeystrokeProofOk && prob.VivaPassed)
                    {
                        continue;
                    }

                    foreach (Dictionary<string, string> sub in recentAc)
                    {
                        if (string.Equals(sub["titleSlug"], prob.TitleSlug, StringComparison.OrdinalIgnoreCase))
                        {
                            long subTs = 0;
                            long.TryParse(sub["timestamp"], out subTs);
                            if (subTs >= dayStartUnix)
                            {
                                prob.KeystrokeProofOk = true;
                                prob.VivaPassed = true;
                                prob.LeetCodeAcceptedOk = true;
                                prob.VerifiedSubmissionId = sub["id"];
                                prob.CompletedAtUnix = nowUnix;
                                _state.SolvedSlugDates[prob.TitleSlug] = istNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                                changed = true;
                                Log("Auto-verified Accepted LeetCode submission for '" + prob.TitleSlug + "' (id=" + sub["id"] + ")");
                                break;
                            }
                        }
                    }
                }

                int newDone = _state.DailyProblems.Count(p => IsProblemCompletedUnlocked(p));
                bool unlockedNow = false;

                if (newDone >= targetCount && _state.UnlockedUntilUnixUtc <= nowUnix)
                {
                    DateTime cutoffUtc = TrustedTimeOracle.ComputeCodingUnlockUntilUtc(utcNow, istNow, _state.UnlockDurationHours);
                    _state.UnlockedUntilUnixUtc = TrustedTimeOracle.ToUnixSeconds(cutoffUtc);
                    _state.GraceStartedUnixUtc = 0;
                    changed = true;
                    unlockedNow = true;
                    Log("ALL " + targetCount + "/" + targetCount + " PROBLEMS AUTO-VERIFIED! Unlocking games until " + TrustedTimeOracle.UtcToIst(cutoffUtc).ToString("yyyy-MM-dd hh:mm tt") + " IST.");
                }

                if (changed)
                {
                    SaveVaultUnlocked();
                    EvaluateAndEnforce();
                }

                Dictionary<string, object> res = new Dictionary<string, object>();
                res["ok"] = true;
                res["previousCount"] = prevDone;
                res["solvedTodayCount"] = newDone;
                res["unlockedNow"] = unlockedNow;
                res["unlockedUntilUnixUtc"] = _state.UnlockedUntilUnixUtc;
                return res;
            }
        }
    }

    public class GameLockWindowsService : ServiceBase
    {
        private LockEngine _engine;

        public GameLockWindowsService()
        {
            this.ServiceName = "GameLockCoreSvc";
            this.CanStop = true;
            this.CanPauseAndContinue = false;
            this.AutoLog = true;
        }

        protected override void OnStart(string[] args)
        {
            string vaultDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "IronGateLock");
            _engine = new LockEngine(vaultDir, 49871, false);
            _engine.Start();
        }

        protected override void OnStop()
        {
            if (_engine != null)
            {
                _engine.Stop();
            }
        }
    }

    public static class Program
    {
        public static void Main(string[] args)
        {
            bool consoleMode = false;
            bool devTestMode = false;
            int port = 49871;
            string vaultDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "IronGateLock");

            if (args != null)
            {
                for (int i = 0; i < args.Length; i++)
                {
                    if (args[i] == "--console") consoleMode = true;
                    else if (args[i] == "--dev-test") devTestMode = true;
                    else if (args[i] == "--port" && i + 1 < args.Length) int.TryParse(args[++i], out port);
                    else if (args[i] == "--vault-dir" && i + 1 < args.Length) vaultDir = args[++i];
                    else if (args[i] == "--mock-lockfile" && i + 1 < args.Length) ValorantMatchInspector.CustomLockfileOverridePath = args[++i];
                    else if (args[i] == "--mock-leetcode-url" && i + 1 < args.Length && devTestMode) LeetCodeServerVerifier.GraphQlEndpointUrl = args[++i];
                }
            }

            if (consoleMode || Environment.UserInteractive)
            {
                LockEngine engine = new LockEngine(vaultDir, port, devTestMode);
                engine.Start();
                Console.WriteLine("GameLock LockEngine running in interactive mode. Press Ctrl+C to exit.");
                Thread.Sleep(Timeout.Infinite);
            }
            else
            {
                ServiceBase.Run(new GameLockWindowsService());
            }
        }
    }
}
