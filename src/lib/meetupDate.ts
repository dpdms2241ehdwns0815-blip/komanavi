// The existing room format stores a month, day and weekday. Restrict input to
// the next twelve months so a month/day can be resolved without a year column.
export function meetupDate(now = new Date()) {
  const japan = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return {
    iso: japan.toISOString().slice(0, 10),
    month: (japan.getUTCMonth() + 1) + '月',
    day: String(japan.getUTCDate()),
    weekday: '日月火水木金土'[japan.getUTCDay()],
  };
}

export function calendarRange(month: string, day: string, now = new Date()) {
  const today = meetupDate(now).iso;
  const year = Number(today.slice(0, 4));
  const suffix = '-' + month.replace('月', '').padStart(2, '0') + '-' + day.padStart(2, '0');
  const anniversary = new Date(Date.UTC(year + 1, Number(today.slice(5, 7)) - 1, Number(today.slice(8)) - 1));
  return {
    min: today,
    max: anniversary.toISOString().slice(0, 10),
    value: String(String(year) + suffix < today ? year + 1 : year) + suffix,
  };
}
