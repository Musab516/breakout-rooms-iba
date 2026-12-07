import { formatDate } from '../time';

export default function DateBlock({ date }) {
  return (
    <div className="booking__date" aria-hidden="true">
      <div className="booking__dow">{formatDate(date, { day: undefined, month: undefined })}</div>
      <div className="booking__day">{Number(date.slice(8, 10))}</div>
      <div className="booking__mon">{formatDate(date, { weekday: undefined, day: undefined })}</div>
    </div>
  );
}
