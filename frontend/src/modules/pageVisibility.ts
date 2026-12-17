// Keep personal secrets out of the console until a workflow can use them.
export function isConsolePageVisible(path: string): boolean {
  return path !== "/secrets/mine"
}
