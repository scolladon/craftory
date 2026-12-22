import { describe, expect, it } from 'vitest';
import manifest from '../package.json' with { type: 'json' };

const CRAFT_NODE_RANGE = '^22.18 || >=24.2';

describe('package manifest', () => {
  it("Given the package manifest, When its Node range is read, Then it is craft's range", () => {
    const sut = manifest;

    const nodeRange = sut.engines.node;

    expect(nodeRange).toBe(CRAFT_NODE_RANGE);
  });

  it('Given the package manifest, When its bin is read, Then craftory is the entry at the root', () => {
    const sut = manifest;

    const bin = sut.bin;

    expect(bin).toEqual({ craftory: 'craftory.ts' });
  });
});
