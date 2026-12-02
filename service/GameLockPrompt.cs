using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace GameLockPrompt
{
    public class PromptForm : Form
    {
        private readonly string _gameLabel;
        private readonly string _subText;
        private readonly string _uiExePath;

        public PromptForm(string gameLabel, string subText, string uiExePath)
        {
            _gameLabel = gameLabel;
            _subText = subText;
            _uiExePath = uiExePath;

            this.FormBorderStyle = FormBorderStyle.None;
            this.StartPosition = FormStartPosition.CenterScreen;
            this.TopMost = true;
            this.ShowInTaskbar = true;
            this.BackColor = Color.FromArgb(14, 14, 18);
            this.ForeColor = Color.FromArgb(244, 244, 245);
            this.ClientSize = new Size(420, 196);
            this.Text = "GameLock";

            try
            {
                string icoPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "icon.ico");
                if (File.Exists(icoPath))
                {
                    this.Icon = new Icon(icoPath);
                }
            }
            catch { }

            BuildUi();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            using (Pen borderPen = new Pen(Color.FromArgb(52, 52, 62), 1))
            {
                e.Graphics.DrawRectangle(borderPen, 0, 0, this.ClientSize.Width - 1, this.ClientSize.Height - 1);
            }
        }

        private void BuildUi()
        {
            Panel dot = new Panel();
            dot.Size = new Size(8, 8);
            dot.Location = new Point(24, 25);
            dot.BackColor = Color.FromArgb(239, 68, 68);
            GraphicsPath gp = new GraphicsPath();
            gp.AddEllipse(0, 0, 8, 8);
            dot.Region = new Region(gp);
            this.Controls.Add(dot);

            Label brand = new Label();
            brand.Text = "GAMELOCK";
            brand.Font = new Font("Segoe UI", 8.5f, FontStyle.Bold);
            brand.ForeColor = Color.FromArgb(161, 161, 170);
            brand.Location = new Point(38, 21);
            brand.AutoSize = true;
            this.Controls.Add(brand);

            Label title = new Label();
            title.Text = _gameLabel + " is Locked";
            title.Font = new Font("Segoe UI Semibold", 16f, FontStyle.Bold);
            title.ForeColor = Color.FromArgb(244, 244, 245);
            title.Location = new Point(22, 52);
            title.Size = new Size(376, 32);
            this.Controls.Add(title);

            Label sub = new Label();
            sub.Text = _subText;
            sub.Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);
            sub.ForeColor = Color.FromArgb(161, 161, 170);
            sub.Location = new Point(24, 88);
            sub.Size = new Size(372, 36);
            this.Controls.Add(sub);

            Button btnSolve = new Button();
            btnSolve.Text = "Solve Problems";
            btnSolve.FlatStyle = FlatStyle.Flat;
            btnSolve.FlatAppearance.BorderSize = 0;
            btnSolve.BackColor = Color.FromArgb(250, 250, 250);
            btnSolve.ForeColor = Color.FromArgb(9, 9, 11);
            btnSolve.Font = new Font("Segoe UI Semibold", 9.5f, FontStyle.Bold);
            btnSolve.Size = new Size(140, 34);
            btnSolve.Location = new Point(24, 138);
            btnSolve.Cursor = Cursors.Hand;
            btnSolve.Click += delegate
            {
                OpenPracticeArena();
                this.Close();
            };
            this.Controls.Add(btnSolve);

            Button btnClose = new Button();
            btnClose.Text = "Close";
            btnClose.FlatStyle = FlatStyle.Flat;
            btnClose.FlatAppearance.BorderColor = Color.FromArgb(46, 46, 54);
            btnClose.FlatAppearance.BorderSize = 1;
            btnClose.BackColor = Color.FromArgb(24, 24, 29);
            btnClose.ForeColor = Color.FromArgb(212, 212, 216);
            btnClose.Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);
            btnClose.Size = new Size(88, 34);
            btnClose.Location = new Point(174, 138);
            btnClose.Cursor = Cursors.Hand;
            btnClose.Click += delegate
            {
                this.Close();
            };
            this.Controls.Add(btnClose);

            this.AcceptButton = btnSolve;
            this.CancelButton = btnClose;
        }

        private void OpenPracticeArena()
        {
            try
            {
                if (!string.IsNullOrEmpty(_uiExePath) && File.Exists(_uiExePath))
                {
                    ProcessStartInfo psi = new ProcessStartInfo(_uiExePath, "--open-practice");
                    psi.WorkingDirectory = Path.GetDirectoryName(_uiExePath);
                    psi.UseShellExecute = true;
                    Process.Start(psi);
                }
            }
            catch { }
        }
    }

    static class Program
    {
        [STAThread]
        static void Main(string[] args)
        {
            bool createdNew;
            using (Mutex mutex = new Mutex(true, "Local\\GameLockPromptPopupMutex", out createdNew))
            {
                if (!createdNew) return;

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                string targetArg = (args != null && args.Length > 0) ? args[0] : "";
                string gameLabel = ResolveGameLabel(targetArg);
                string subText = "Solve 5 problems to unlock";
                string uiExePath = ResolveUiExePath("");

                try
                {
                    PostJson("http://127.0.0.1:49871/api/notify-intercept",
                        "{\"processName\":\"" + EscapeJson(gameLabel) + "\"}");

                    string statusJson = GetString("http://127.0.0.1:49871/api/status");
                    if (!string.IsNullOrEmpty(statusJson))
                    {
                        JavaScriptSerializer jss = new JavaScriptSerializer();
                        Dictionary<string, object> st = jss.Deserialize<Dictionary<string, object>>(statusJson);
                        if (st != null)
                        {
                            int solved = st.ContainsKey("solvedTodayCount") ? Convert.ToInt32(st["solvedTodayCount"]) : 0;
                            bool curfew = st.ContainsKey("isAfterCutoffCurfew") && Convert.ToBoolean(st["isAfterCutoffCurfew"]);
                            int remaining = Math.Max(0, 5 - solved);

                            if (curfew)
                            {
                                subText = "After 1:30 AM curfew · Solve 5 problems after 5:00 AM";
                            }
                            else
                            {
                                subText = string.Format("Solve {0} more problem{1} to unlock (or wait for Saturday)",
                                    remaining, remaining == 1 ? "" : "s");
                            }

                            if (st.ContainsKey("uiExecutablePath") && st["uiExecutablePath"] != null)
                            {
                                uiExePath = ResolveUiExePath(st["uiExecutablePath"].ToString());
                            }
                        }
                    }
                }
                catch { }

                Application.Run(new PromptForm(gameLabel, subText, uiExePath));
            }
        }

        private static string ResolveGameLabel(string rawPath)
        {
            if (string.IsNullOrWhiteSpace(rawPath)) return "Game";
            string lower = rawPath.ToLowerInvariant();
            if (lower.Contains("valorant") || lower.Contains("riotclient")) return "VALORANT";
            try
            {
                return Path.GetFileNameWithoutExtension(rawPath);
            }
            catch
            {
                return "Game";
            }
        }

        private static string ResolveUiExePath(string fromService)
        {
            if (!string.IsNullOrWhiteSpace(fromService) && File.Exists(fromService))
                return fromService;

            string txtPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ui_path.txt");
            if (File.Exists(txtPath))
            {
                string p = File.ReadAllText(txtPath, Encoding.UTF8).Trim();
                if (File.Exists(p)) return p;
            }

            string userDownloads = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                @"Downloads\GAME LOCK\dist\GameLock\GameLock.exe");
            if (File.Exists(userDownloads)) return userDownloads;

            return "";
        }

        private static string GetString(string url)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = "GET";
            req.Timeout = 800;
            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                return sr.ReadToEnd();
            }
        }

        private static void PostJson(string url, string json)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = "POST";
            req.ContentType = "application/json";
            req.Timeout = 800;
            byte[] b = Encoding.UTF8.GetBytes(json);
            req.ContentLength = b.Length;
            using (Stream s = req.GetRequestStream())
            {
                s.Write(b, 0, b.Length);
            }
            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse()) { }
        }

        private static string EscapeJson(string s)
        {
            return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"");
        }
    }
}
