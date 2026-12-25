export function insertNext(queue, current, track) {
  if (!track || track.id === current?.id) return queue;
  const result = queue.filter(item => item.id !== track.id);
  const index = result.findIndex(item => item.id === current?.id);
  result.splice(index + 1, 0, track);
  return result;
}