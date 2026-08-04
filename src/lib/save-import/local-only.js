export const excludeLocalOnlyRuns = (games, loadRun) =>
  Object.fromEntries(
    Object.entries(games || {}).filter(([id]) => {
      try {
        const value = loadRun(id)
        const data = typeof value === 'string' ? JSON.parse(value) : value
        return data?.__localOnly !== true
      } catch (_error) {
        return true
      }
    })
  )
