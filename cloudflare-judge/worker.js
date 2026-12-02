const IST_OFFSET_MS = 330 * 60 * 1000; // UTC + 05:30

function getIstParts(utcMs = Date.now()) {
  const istDate = new Date(utcMs + IST_OFFSET_MS);
  const dayOfWeek = istDate.getUTCDay();
  const hours = istDate.getUTCHours();
  const minutes = istDate.getUTCMinutes();

  const gamingShifted = new Date(utcMs + IST_OFFSET_MS - 5 * 3600 * 1000);
  const gamingDayKey = gamingShifted.toISOString().slice(0, 10);

  const cutoffShifted = new Date(Date.UTC(
    gamingShifted.getUTCFullYear(),
    gamingShifted.getUTCMonth(),
    gamingShifted.getUTCDate() + 1,
    1, 30, 0
  ));
  const cutoffUtcUnix = Math.floor((cutoffShifted.getTime() - IST_OFFSET_MS) / 1000);
  const isAfterCurfew = (hours > 1 || (hours === 1 && minutes >= 30)) && hours < 5;

  return {
    utcUnix: Math.floor(utcMs / 1000),
    istIso: istDate.toISOString().replace('T', ' ').slice(0, 19) + ' IST',
    isSaturday: dayOfWeek === 6,
    isAfterCurfew,
    gamingDayKey,
    cutoffUtcUnix
  };
}

async function fetchLeetCodeProfile(username) {
  const query = `
    query verifyCoder($username: String!) {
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
    }
  `;

  const resp = await fetch('https://leetcode.com/graphql', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 GameLockCloudJudge/2.0',
      'Referer': 'https://leetcode.com/'
    },
    body: JSON.stringify({ query, variables: { username } })
  });

  if (!resp.ok) throw new Error(`LeetCode HTTP ${resp.status}`);
  const json = await resp.json();
  if (!json.data || !json.data.matchedUser) {
    throw new Error(`LeetCode user '${username}' not found`);
  }

  const acNums = json.data.matchedUser.submitStatsGlobal.acSubmissionNum || [];
  const allEntry = acNums.find(x => x.difficulty === 'All');
  return {
    totalUniqueSolved: allEntry ? allEntry.count : 0,
    recentAccepted: json.data.recentAcSubmissionList || []
  };
}

async function hmacSign(secret, payloadStr) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payloadStr));
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(request, env) {
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Content-Type': 'application/json; charset=utf-8'
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    const timeInfo = getIstParts();

    if (url.pathname === '/status') {
      return new Response(JSON.stringify({ ok: true, time: timeInfo }), { headers: corsHeaders });
    }

    if (url.pathname === '/verify-unlock' && request.method === 'POST') {
      try {
        const body = await request.json();
        const username = (body.username || '').trim();
        const assignedSlugs = Array.isArray(body.assignedSlugs) ? body.assignedSlugs : [];
        const minTimestamp = Number(body.minTimestamp || 0);

        if (timeInfo.isSaturday) {
          const payload = `UNLOCK|SATURDAY|${timeInfo.gamingDayKey}|${timeInfo.utcUnix + 86400}`;
          const signature = env.JUDGE_SECRET ? await hmacSign(env.JUDGE_SECRET, payload) : 'PUBLIC_MODE';
          return new Response(JSON.stringify({
            ok: true,
            unlocked: true,
            reason: 'SATURDAY_24H',
            time: timeInfo,
            payload,
            signature
          }), { headers: corsHeaders });
        }

        if (timeInfo.isAfterCurfew) {
          return new Response(JSON.stringify({
            ok: false,
            unlocked: false,
            error: 'Night curfew active (1:30 AM – 5:00 AM IST).'
          }), { status: 403, headers: corsHeaders });
        }

        if (!username || assignedSlugs.length < 5) {
          return new Response(JSON.stringify({
            ok: false,
            unlocked: false,
            error: 'Username and 5 assigned slugs required.'
          }), { status: 400, headers: corsHeaders });
        }

        const lc = await fetchLeetCodeProfile(username);
        const recentSlugs = new Set(
          lc.recentAccepted
            .filter(sub => Number(sub.timestamp) >= minTimestamp)
            .map(sub => sub.titleSlug.toLowerCase())
        );

        const missing = assignedSlugs.filter(s => !recentSlugs.has(String(s).toLowerCase()));
        if (missing.length > 0) {
          return new Response(JSON.stringify({
            ok: true,
            unlocked: false,
            missingSlugs: missing,
            solvedCount: 5 - missing.length
          }), { headers: corsHeaders });
        }

        const payload = `UNLOCK|CODING5|${username}|${timeInfo.cutoffUtcUnix}`;
        const signature = env.JUDGE_SECRET ? await hmacSign(env.JUDGE_SECRET, payload) : 'PUBLIC_MODE';

        return new Response(JSON.stringify({
          ok: true,
          unlocked: true,
          reason: 'STRIVER_DP_5_SOLVED',
          unlockUntilUtcUnix: timeInfo.cutoffUtcUnix,
          time: timeInfo,
          payload,
          signature
        }), { headers: corsHeaders });
      } catch (err) {
        return new Response(JSON.stringify({ ok: false, error: err.message }), {
          status: 500,
          headers: corsHeaders
        });
      }
    }

    return new Response(JSON.stringify({ ok: false, error: 'Not found' }), {
      status: 404,
      headers: corsHeaders
    });
  }
};
