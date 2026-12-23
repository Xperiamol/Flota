// Match Android's separators, deduplication and letter/digit requirement.
function searchKeywords(query) {
  return [...new Set(String(query ?? '').toLowerCase()
    .split(/[\t\n\v\f\r /,，、|;；]+/)
    .map(word => word.trim())
    .filter(word => /[\p{L}\p{Nd}]/u.test(word)))];
}

module.exports = { searchKeywords };
