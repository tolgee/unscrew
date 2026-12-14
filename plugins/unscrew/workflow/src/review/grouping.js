const Groups = {
  forItems(run, items) {
    const { ceiling, modelOverride, batchMode, batching } = run.config
    const modelOf = (item) => modelOverride || Models.underCeiling(item.model, ceiling)
    if (!batchMode) return items.map((item) => ({ model: modelOf(item), items: [item] }))
    const buckets = new Map()
    for (const item of items) {
      const model = modelOf(item)
      if (!buckets.has(model)) buckets.set(model, [])
      buckets.get(model).push(item)
    }
    const groups = []
    for (const [model, bucket] of buckets) {
      for (let i = 0; i < bucket.length; i += batching) groups.push({ model, items: bucket.slice(i, i + batching) })
    }
    return groups
  },

  isSolo(group) {
    return group.items.length === 1
  },

  tag(group) {
    if (Groups.isSolo(group)) return nameTag(group.items[0])
    return `batch-of-${group.items.length}`
  },

  openFindingsCarriedIn(run, group) {
    return group.items.reduce((sum, item) => sum + ((run.reviewers.get(item.name) || {}).lastOpenCount || 0), 0)
  },
}

function nameTag(item) {
  return item.shape === 'rule' ? `rule/${item.name}` : item.name
}
