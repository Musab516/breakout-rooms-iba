// Shared page/limit/sort/order parsing for list routes (D4 2.3).
function parseIntParam(value, min, max) {
  if (value === undefined) return { value: undefined };
  if (!/^\d+$/.test(String(value))) return { error: true };
  const n = Number(value);
  return n < min || n > max ? { error: true } : { value: n };
}

function parseList(q, sorts, defaultSort) {
  const fields = {};
  const page = parseIntParam(q.page, 1, 100000);
  const limit = parseIntParam(q.limit, 1, 50);
  if (page.error) fields.page = 'page must be a whole number of 1 or more.';
  if (limit.error) fields.limit = 'limit must be between 1 and 50.';
  const sort = q.sort ?? defaultSort;
  if (!Object.keys(sorts).includes(sort)) fields.sort = `sort must be one of: ${Object.keys(sorts).join(', ')}.`;
  const order = q.order ?? 'asc';
  if (!['asc', 'desc'].includes(order)) fields.order = 'order must be asc or desc.';
  const p = page.value ?? 1;
  const l = limit.value ?? 20;
  return { fields, page: p, limit: l, offset: (p - 1) * l, sort, order };
}

function pagination(total, page, limit) {
  return { total, page, limit, totalPages: Math.ceil(total / limit) };
}

module.exports = { parseIntParam, parseList, pagination };
