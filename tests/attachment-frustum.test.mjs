import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { UPDATE_FIELDS } from '../dist/code/generated/updateFields.js';
import { NO_RENDER_INPUTS } from '../dist/code/browser/renderworker/RenderInputs.js';
import { attachedGlow, enchantGlowSource } from '../dist/code/browser/data/ItemEnchantments.js';
import { rendererHarness, withInertFields } from './source-pins.mjs';

// Exercise the actual attachment construction method; the asset request/build boundary is stubbed. 13.09 (09.12, lane
// look): compiled from the member's own text by the shared harness; the collaborators whose answer is nothing to this
// test (slot depth, glow anchors and models, the item's emitters) are left to `inert`.
const Harness = await rendererHarness(['#updateAttachments'], {
  UPDATE_FIELDS, attachmentPoint: () => 1, worldAttachmentPoint: () => 1, sheatheOf: () => undefined, // 05.10-A7a-G2 6.08
  glowSlotsKey: () => "", glowPlacement: () => [], mountGlowBodies: () => 0, glowAnchorsOf: () => [], // 05.10-A7a-G2: 6.14
  attachmentOffset: () => new THREE.Vector3(), attachmentRotation: () => undefined,
  TEXTURE_TYPE_OBJECT_SKIN: 2, EVERY_GEOSET: 'all',
  attachedOf: (metadata) => metadata?.appearance?.attached, // 05.10-A7a-B 6.02
  attachedGlow, enchantGlowSource, // 22.10 ARC-2 S2a: the glow is read from the pushed tables
  boneOf: (...args) => currentBone(...args),
});
let currentBone = () => undefined;

function fixture() {
  const root = new THREE.Group(), bone = new THREE.Bone();
  root.add(bone);
  currentBone = () => bone;
  const harness = withInertFields(new Harness());
  const geometry = new THREE.BoxGeometry(1, 2, 0.5);
  geometry.computeBoundingSphere();
  // 22.10 ARC-2 S2a: nothing pushed (`setRenderInputs`), so no enchant tables and no glow, as before.
  Object.assign(harness, { inputs: NO_RENDER_INPUTS, unitBuildBudget: { take: () => true, done() {} }, builtUnits: {}, // P2-09a: done() ends a build
    programWarmup: { registerObject() {} },
    shownSheathOf: () => undefined, // 5.05 (15.11, combat7): no shown state — the byte stands
    wvmBuild: () => ({ geometry, materials: [new THREE.MeshBasicMaterial()] }) });
  const unit = { attached: new Map(), skinned: {}, template: {} };
  harness.updateAttachments(unit, { appearance: { attached: [{ slot: 15, side: 0, model: 'weapon', texture: '' }] } },
    { fields: new Map() }, { model: () => ({ wvm: {} }) }, { wvm: { attachments: [{}] } });
  return { root, bone, mesh: [...unit.attached.values()][0] };
}

function frustum(extent) {
  const camera = new THREE.OrthographicCamera(-extent, extent, extent, -extent, 0.1, 100);
  camera.position.z = 20;
  camera.updateMatrixWorld();
  return new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
}
const submits = (mesh, view) => !mesh.frustumCulled || view.intersectsObject(mesh);

test('rigid equipment outside the view is culled using its current bone transform', () => {
  const { root, bone, mesh } = fixture();
  const view = frustum(10);
  assert.equal(mesh.frustumCulled, true);
  for (const x of [0, 50, 0, -50, 0]) {
    root.position.x = x;
    bone.rotation.z += 0.7;
    root.scale.set(1.2, 2, 0.8);
    root.updateMatrixWorld(true);
    assert.equal(submits(mesh, view), x === 0, 'entry and exit use the current world matrix');
  }
});

test('offscreen equipment can still enter the independent shadow camera', () => {
  const { root, mesh } = fixture();
  mesh.castShadow = true;
  root.position.x = 50;
  root.updateMatrixWorld(true);
  assert.equal(submits(mesh, frustum(10)), false);
  assert.equal(submits(mesh, frustum(100)), true);
  root.position.x = 200;
  root.updateMatrixWorld(true);
  assert.equal(submits(mesh, frustum(100)), false);
});

test('an attachment whose centre is past the edge remains when its scaled bounds overlap', () => {
  const { root, bone, mesh } = fixture();
  root.position.x = 10.5;
  bone.rotation.z = Math.PI / 2;
  bone.scale.setScalar(2);
  root.updateMatrixWorld(true);
  assert.equal(submits(mesh, frustum(10)), true);
});
