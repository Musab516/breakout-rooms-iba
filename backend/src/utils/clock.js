// One place to read the current time, so tests can fix it (D5 TC-15, TC-19, TC-31).
let fixed = null;
function now() { return fixed ? new Date(fixed) : new Date(); }
function setNow(value) { fixed = value === null ? null : new Date(value).getTime(); }
module.exports = { now, setNow };
