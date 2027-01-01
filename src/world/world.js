import * as THREE from 'three';
import { G } from '../core/ctx.js';
import { U, makeNoise, makeStaticMaterial } from '../gfx/materials.js';
import { Sky } from '../gfx/sky.js';
import { Water } from '../gfx/water.js';
import { buildLayout, districtAt } from './layout.js';
import { buildHeights, buildTerrainMesh, heightTexture } from './terrain.js';
import { initProps, buildProps, buildLampMap, updateProps, flushLampMap, mendProps } from './props.js';
import { buildCity, buildCityMeshes, poi, footprints, parking } from './city.js';
import { buildSigns } from './signs.js';
import { buildLanes, buildRoadMeshes, buildSignals, buildWalks, dressStreets, updateSignals } from './roads.js';
import { plantWilds } from './nature.js';
import { Landmarks } from './landmarks.js';
import { planWonders, buildWonders, spots } from './wonders.js';

/** The graphics chip keeps its own copy of every shape. Buildings and ground never change, so the page lets go of its copy as soon as that has been made. */
function settle(...roots) { for (const r of roots) r.traverse((o) => { const g = o.geometry; if (g) for (const a of [...Object.values(g.attributes), g.index]) a?.onUpload(drop); }); }
function drop() { this.array = null; }

/** Builds the island in stages so the loading bar can move between them. */
export function* buildWorld(scene) {
  const w = (G.world = { poi, footprints, parking, districtAt, spots });
  yield 'Surveying the island'; U.uNoise.value = makeNoise(); buildLayout(); buildHeights();
  yield 'Pouring concrete'; initProps(); buildCity();
  yield 'Painting road lines'; buildLanes(); buildSignals(scene); buildWalks(); dressStreets();
  yield 'Planting palms'; planWonders(); plantWilds();
  yield 'Raising towers'; w.staticMat = makeStaticMaterial(true); w.city = buildCityMeshes(scene, w.staticMat); w.wonders = buildWonders(scene, w.staticMat); buildSigns(scene);
  yield 'Raking the beach'; w.terrain = buildTerrainMesh(scene); buildRoadMeshes(scene);
  yield 'Hanging street lamps'; w.props = buildProps(scene, w.staticMat); buildLampMap();
  yield 'Filling the sea'; w.water = new Water(scene, heightTexture()); w.sky = new Sky(scene); w.landmarks = new Landmarks(scene);
  let mend = 0;
  w.update = (dt, cam) => {
    U.uTime.value += dt; w.sky.update(dt, G.renderer); w.water.update(cam, w.sky); updateSignals(dt); updateProps(cam.position, w.detail ?? 1, false, w.shade ?? 1); w.landmarks.update(dt, cam); flushLampMap();
    if ((mend += dt) > 5) { mend = 0; mendProps(cam.position.x, cam.position.z); }
  };
  updateProps(new THREE.Vector3(), 1, true); settle(w.city, w.wonders, w.terrain);
}
