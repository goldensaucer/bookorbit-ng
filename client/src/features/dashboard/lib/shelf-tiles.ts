/** The widest shelf shows sixteen covers across, the narrowest three. */
export const COVERS_ACROSS =
  '[--across:3] [--gap:14px] @[520px]:[--across:4] @[620px]:[--across:5] @[620px]:[--gap:18px] @[760px]:[--across:6] @[900px]:[--across:7] @[1040px]:[--across:8] @[1190px]:[--across:9] @[1340px]:[--across:10] @[1490px]:[--across:11] @[1640px]:[--across:12] @[1940px]:[--across:14] @[2240px]:[--across:16]'
export const TILE = 'w-[calc((100cqi-(var(--across)-1)*var(--gap))/var(--across))]'
