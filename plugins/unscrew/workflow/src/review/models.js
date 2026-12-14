const MODEL_RANK = { haiku: 1, sonnet: 2, opus: 3, fable: 4 }

const RANK_MODEL = Object.fromEntries(Object.entries(MODEL_RANK).map(([m, r]) => [r, m]))

const Models = {
  DEFAULT: 'opus',

  choices() {
    return Object.keys(MODEL_RANK)
  },

  pinned(model, ceiling) {
    return Object.hasOwn(MODEL_RANK, ceiling) ? model : ceiling
  },

  underCeiling(reviewerModel, ceiling) {
    if (!Object.hasOwn(MODEL_RANK, ceiling)) return ceiling
    const targetRank = MODEL_RANK[reviewerModel]
    const ceilingRank = MODEL_RANK[ceiling]
    return RANK_MODEL[Math.min(targetRank, ceilingRank)]
  },
}
