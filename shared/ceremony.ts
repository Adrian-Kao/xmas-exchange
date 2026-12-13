// A room has one calendar day for everyone, including guests travelling abroad.
const calendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function exchangeDay(instant: string | number = Date.now()) {
  const parts = calendar.formatToParts(new Date(instant));
  const part = (type: string) => parts.find(p => p.type === type)!.value;
  return [part('year'), part('month'), part('day')].join('-');
}

export function exchangeStart(day: string) {
  return new Date(day + 'T00:00:00+08:00').toISOString();
}
