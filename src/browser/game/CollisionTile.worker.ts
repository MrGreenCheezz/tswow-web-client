import { answerCollisionTileRequest, type CollisionTileRequest, type CollisionTileResponse } from "./CollisionTilePack.js";

const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<CollisionTileRequest>) => void;
  postMessage(message: CollisionTileResponse, transfer: ArrayBuffer[]): void;
};

// 13.12 (12.11, ENV-18): asks the gateway for a collision tile and reads it off the page's thread,
// then hands it over flat (CollisionTilePack.ts). The answer comes from one place shared with the tests.
scope.onmessage = ({ data: request }) => {
  void answerCollisionTileRequest(request).then(({ message, transfer }) => scope.postMessage(message, transfer));
};
