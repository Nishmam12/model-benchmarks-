import * as THREE from 'three';
import { createRocks } from './props/rocks.js';
import { createLantern } from './props/lantern.js';
import { createPlants } from './props/plants.js';
import { createScatter } from './props/scatter.js';

export function createProps(ctx) {
  const object = new THREE.Group();
  object.name = 'props';

  const subs = [];

  const rocks = createRocks(ctx);
  subs.push(rocks);
  object.add(rocks.object);

  const lantern = createLantern(ctx);
  subs.push(lantern);
  object.add(lantern.object);

  const plants = createPlants(ctx);
  subs.push(plants);
  object.add(plants.object);

  const scatter = createScatter(ctx, ctx.trees.crowns);
  subs.push(scatter);
  object.add(scatter.object);

  function update(dt, t) {
    for (const sub of subs) {
      if (sub && typeof sub.update === 'function') sub.update(dt, t);
    }
  }

  return { object, update, lamps: lantern.lamps ?? [] };
}
