import { setTodoCompleted } from '../api/todoAPI'

const pendingById = new Map()

async function applyLatest(id, queue) {
  while (queue.next) {
    const request = queue.next
    queue.next = null
    try {
      const todo = await setTodoCompleted(id, request.completed)
      request.resolve(queue.next ? undefined : todo)
    } catch (error) {
      if (queue.next) request.resolve(undefined)
      else request.reject(error)
    }
  }
  pendingById.delete(id)
}

// Superseded requests resolve without a row so only the latest click updates the UI.
export function setLinkedTodo(id, completed) {
  return new Promise((resolve, reject) => {
    const request = { completed, resolve, reject }
    const existing = pendingById.get(id)
    if (existing) {
      existing.next?.resolve(undefined)
      existing.next = request
      return
    }
    const queue = { next: request }
    pendingById.set(id, queue)
    void applyLatest(id, queue)
  })
}
