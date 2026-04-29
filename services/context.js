const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function timeOfDay(hour) {
  if (hour < 5) return 'late night';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  if (hour < 21) return 'evening';
  return 'night';
}

function buildContext({ now = new Date(), tzOffsetMin = 0, weather = null, calendarTitle = null } = {}) {
  const localMs = now.getTime() - tzOffsetMin * 60000;
  const local = new Date(localMs);
  const hour = local.getUTCHours();
  const dow = DOW[local.getUTCDay()];
  const tod = timeOfDay(hour);
  return {
    hour,
    dow,
    tod,
    isWeekend: dow === 'Saturday' || dow === 'Sunday',
    localIso: local.toISOString(),
    weather: weather || null,
    calendarTitle: calendarTitle || null,
  };
}

function contextHints(ctx) {
  if (!ctx) return '';
  const bits = [
    `It is currently ${ctx.tod} on ${ctx.dow} (local hour ${ctx.hour}).`,
  ];
  if (ctx.weather) bits.push(`Weather: ${ctx.weather}.`);
  if (ctx.calendarTitle) bits.push(`The user is currently at: "${ctx.calendarTitle}".`);
  bits.push('Make references to time-of-day, day-of-week, or the situation feel natural. Do not mention the weather literally unless it fits.');
  return bits.join(' ');
}

async function fetchWeather(lat, lng) {
  if (!process.env.WEATHER_API_KEY || lat == null || lng == null) return null;
  try {
    const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lng}&appid=${process.env.WEATHER_API_KEY}&units=imperial`;
    const r = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) return null;
    const j = await r.json();
    const desc = j.weather && j.weather[0] ? j.weather[0].description : null;
    const temp = j.main ? Math.round(j.main.temp) : null;
    if (!desc) return null;
    return temp != null ? `${desc}, ${temp}°F` : desc;
  } catch {
    return null;
  }
}

module.exports = { buildContext, contextHints, fetchWeather, timeOfDay };
