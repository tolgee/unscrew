const Groups = {
  forItems(run, items) {
    const { ceiling, modelOverride, batchMode, batching } = run.config
    const modelOf = (item) => modelOverride || Models.underCeiling(item.model, ceiling)
    if (!items.length) return []
    if (!batchMode) return items.map((item) => ({ model: modelOf(item), items: [item] }))
    const buckets = new Map()
    for (const item of items) {
      const tier = modelOf(item)
      if (!buckets.has(tier)) buckets.set(tier, [])
      buckets.get(tier).push(item)
    }
    const groups = []
    for (const [tier, bucket] of buckets) {
      for (let i = 0; i < bucket.length; i += batching) groups.push({ model: tier, items: bucket.slice(i, i + batching) })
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
