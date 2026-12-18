/// <reference types="node" />

import { Graph, type GraphController } from './Graph.ts';
import { printHeader, runScenarios, type Scenario } from '@compulim/common/helper.benchmark.js';
import { toJSONValue } from './toJSONValue.ts';

// Run with "npm run benchmark:json-literal", environment variables:
// - BENCHMARK_DURATION_MS: duration of each measurement, defaults to 150.
// - BENCHMARK_SIZES: comma-separated number of elements or properties of the value, defaults to "10,100,1000,10000".

type Implementation = {
  readonly name: string;
  /** Returns a function which clones the value, it is called once per scenario and size. */
  create(): (value: unknown) => unknown;
};

function deepFreeze(value: unknown): unknown {
  if (typeof value === 'object' && value !== null) {
    for (const propertyValue of Object.values(value)) {
      deepFreeze(propertyValue);
    }

    Object.freeze(value);
  }

  return value;
}

function createGraph(): { readonly controller: GraphController; readonly graph: Graph } {
  let controller: GraphController | undefined;

  const graph = new Graph({
    start(c) {
      controller = c;
    }
  });

  if (!controller) {
    throw new Error('start() must be called when graph is constructed');
  }

  controller.edit(({ insertNode }) => {
    insertNode('_:message-1')['@type'].add('Message');
  });

  return { controller, graph };
}

const implementations: readonly Implementation[] = [
  {
    name: 'JSON.parse(JSON.stringify())',
    create: () => value => JSON.parse(JSON.stringify(value))
  },
  {
    name: 'JSON + deep freeze',
    create: () => value => deepFreeze(JSON.parse(JSON.stringify(value)))
  },
  {
    name: 'toJSONValue',
    create: () => toJSONValue
  },
  {
    // End-to-end: writes a JSON literal to a node, the JSON literal is cloned and frozen when edit() ends.
    name: 'edit()',
    create: () => {
      const { controller, graph } = createGraph();
      const node = graph.queryByIdentifier('_:message-1')!;

      return value =>
        controller.edit(() => {
          node['value'] = [{ '@type': '@json', '@value': value }];
        });
    }
  }
];

function range(size: number): number[] {
  return Array.from({ length: size }, (_, index) => index);
}

function createScenario(name: string, createValue: (size: number) => unknown): Scenario<Implementation> {
  return {
    name,
    setup: (implementation, size) => {
      const clone = implementation.create();
      const value = createValue(size);

      return { op: () => clone(value) };
    }
  };
}

const scenarios: readonly Scenario<Implementation>[] = [
  createScenario('Array of N numbers', size => range(size)),
  createScenario('Array of N strings', size => range(size).map(index => `value-${index}`)),
  createScenario('Object with N properties', size =>
    Object.fromEntries(range(size).map(index => [`key${index}`, index]))
  ),
  createScenario('Array of N small objects', size =>
    range(size).map(index => ({ id: index, name: `name-${index}`, tags: ['a', 'b'], visible: true }))
  ),
  createScenario('Object with N nested objects (depth of 10)', size =>
    Object.fromEntries(
      range(size).map(index => {
        let value: unknown = index;

        for (let depth = 0; depth < 10; depth++) {
          value = { value };
        }

        return [`key${index}`, value];
      })
    )
  )
];

printHeader(
  'JSON.parse(JSON.stringify()) is the baseline, "JSON + deep freeze" also freezes the result like toJSONValue does.'
);
runScenarios(implementations, scenarios);
