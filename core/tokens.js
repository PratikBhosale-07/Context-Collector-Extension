// Rough token estimate: about 4 characters per token for English text.
// Each AI counts tokens a little differently, so treat the result as a guide.
export function estimateTokens(text) {
  if (typeof text !== 'string' || text.length === 0) return 0;
  return Math.ceil(text.length / 4);
}
