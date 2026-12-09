/** What can say whether its data around a point of a map has answered: the terrain client, the collision source. */
export interface StreamReadiness {
  isReady(map: number | undefined, x: number, y: number): boolean;
}

/** The two streams a same-map teleport's destination waits for, read off the world context (`game`). */
export interface DestinationStreams {
  readonly terrain: StreamReadiness | undefined;
  readonly collision: StreamReadiness | undefined;
}

/**
 * 1.17 (09.12, out of `EnterWorld.ts`): whether a teleport's destination has streamed in — the loading screen's own
 * release test (LoadingScreen.ts `terrainReady`/`collisionReady`): the terrain and the VMAP collision around the point
 * have both answered. The collision is not asked when the terrain has not answered.
 */
export function destinationStreamed(streams: DestinationStreams, map: number, x: number, y: number): boolean {
  return streams.terrain?.isReady(map, x, y) === true
    && streams.collision?.isReady(map, x, y) === true;
}
