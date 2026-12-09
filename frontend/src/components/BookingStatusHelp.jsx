const HELP = {
  Pending: 'Waiting for admin review. This time is not reserved until the request is approved.',
  Approved: 'Confirmed. The room is reserved for this booking.',
  Rejected: 'This request was not approved. Check the reason, then choose another time if needed.',
  Cancelled: 'This booking was cancelled, so the time is available to other students.',
  Completed: 'This booking has finished.'
};

export default function BookingStatusHelp({ status }) {
  const text = HELP[status];
  return text ? <p className={`booking__status-help booking__status-help--${status.toLowerCase()}`} role="note">{text}</p> : null;
}
