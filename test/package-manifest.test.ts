import { describe, expect, it } from 'vitest';
import manifest from '../package.json' with { type: 'json' };
import { NODE_RANGE } from '../src/preflight.ts';

const CRAFT_NODE_RANGE = '^22.18 || >=24.2';

describe('package manifest', () => {
  it("Given the package manifest, When its Node range is read, Then it is craft's range", () => {
    const sut = manifest;

    const nodeRange = sut.engines.node;

    expect(nodeRange).toBe(CRAFT_NODE_RANGE);
  });

  it('Given the Node range that preflight checks, When it is compared with the package manifest, Then both are the same', () => {
    const sut = NODE_RANGE;

    const nodeRange = manifest.engines.node;

    expect(sut).toBe(nodeRange);
  });

  it('Given the package manifest, When its bin is read, Then craftory is the entry at the root', () => {
    const sut = manifest;

    const bin = sut.bin;

    expect(bin).toEqual({ craftory: 'craftory.ts' });
  });
});
