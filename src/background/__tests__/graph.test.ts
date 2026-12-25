// Copyright 2024
// Unit tests for WeightedGraph

import { WeightedGraph } from '../utils/graph';

describe('WeightedGraph', () => {
  let graph: WeightedGraph;

  beforeEach(() => {
    graph = new WeightedGraph();
  });

  describe('Node operations', () => {
    test('should add nodes', () => {
      graph.addNode(1);
      graph.addNode(2);
      graph.addNode(3);

      expect(graph.nodeCount).toBe(3);
      expect(graph.getNodeIds()).toEqual(expect.arrayContaining([1, 2, 3]));
    });

    test('should not add duplicate nodes', () => {
      graph.addNode(1);
      graph.addNode(1);

      expect(graph.nodeCount).toBe(1);
    });

    test('should remove nodes', () => {
      graph.addNode(1);
      graph.addNode(2);
      graph.addEdge(1, 2, 0.8);

      graph.removeNode(1);

      expect(graph.nodeCount).toBe(1);
      expect(graph.getNodeIds()).toEqual([2]);
      expect(graph.getNeighbors(2)).toEqual([]);
    });

    test('should handle removing non-existent node', () => {
      graph.addNode(1);
      graph.removeNode(999);

      expect(graph.nodeCount).toBe(1);
    });
  });

  describe('Edge operations', () => {
    test('should add edges between nodes', () => {
      graph.addEdge(1, 2, 0.8);

      expect(graph.edgeCount).toBe(1);
      expect(graph.getEdgeWeight(1, 2)).toBe(0.8);
      expect(graph.getEdgeWeight(2, 1)).toBe(0.8); // Undirected
    });

    test('should automatically create nodes when adding edges', () => {
      graph.addEdge(1, 2, 0.5);

      expect(graph.nodeCount).toBe(2);
    });

    test('should remove edges', () => {
      graph.addEdge(1, 2, 0.8);
      graph.removeEdge(1, 2);

      expect(graph.edgeCount).toBe(0);
      expect(graph.getEdgeWeight(1, 2)).toBeUndefined();
    });

    test('should get neighbors', () => {
      graph.addEdge(1, 2, 0.8);
      graph.addEdge(1, 3, 0.6);
      graph.addEdge(2, 4, 0.7);

      expect(graph.getNeighbors(1)).toEqual(expect.arrayContaining([2, 3]));
      expect(graph.getNeighbors(2)).toEqual(expect.arrayContaining([1, 4]));
      expect(graph.getNeighbors(3)).toEqual([1]);
    });

    test('should get all edges', () => {
      graph.addEdge(1, 2, 0.8);
      graph.addEdge(2, 3, 0.6);
      graph.addEdge(3, 4, 0.7);

      const edges = graph.getEdges();
      expect(edges.length).toBe(3);

      // Check that all edges are present (order doesn't matter)
      const edgeSet = new Set(
        edges.map((e) => {
          const [id1, id2] = [e.from, e.to].sort();
          return `${id1}-${id2}-${e.weight}`;
        })
      );

      expect(edgeSet).toContain('1-2-0.8');
      expect(edgeSet).toContain('2-3-0.6');
      expect(edgeSet).toContain('3-4-0.7');
    });
  });

  describe('Connected components', () => {
    test('should find single connected component', () => {
      // Create a fully connected triangle
      graph.addEdge(1, 2, 0.8);
      graph.addEdge(2, 3, 0.7);
      graph.addEdge(3, 1, 0.6);

      const components = graph.findConnectedComponents(0.5);

      expect(components.length).toBe(1);
      expect(components[0]).toEqual(expect.arrayContaining([1, 2, 3]));
    });

    test('should find multiple connected components', () => {
      // Create two separate clusters
      graph.addEdge(1, 2, 0.8);
      graph.addEdge(2, 3, 0.7);

      graph.addEdge(4, 5, 0.9);
      graph.addEdge(5, 6, 0.85);

      const components = graph.findConnectedComponents(0.5);

      expect(components.length).toBe(2);

      // Check that we have the right groups
      const sortedComponents = components
        .map((c) => c.sort())
        .sort((a, b) => a[0] - b[0]);
      expect(sortedComponents[0]).toEqual([1, 2, 3]);
      expect(sortedComponents[1]).toEqual([4, 5, 6]);
    });

    test('should respect threshold when finding components', () => {
      // Create graph where some edges are below threshold
      graph.addEdge(1, 2, 0.8);
      graph.addEdge(2, 3, 0.3); // Below threshold
      graph.addEdge(3, 4, 0.7);

      const components = graph.findConnectedComponents(0.5);

      // With threshold 0.5, edge 2-3 is ignored, so we get two components
      expect(components.length).toBe(2);
    });

    test('should handle isolated nodes', () => {
      graph.addNode(1);
      graph.addNode(2);
      graph.addNode(3);

      const components = graph.findConnectedComponents(0);

      expect(components.length).toBe(3);
      expect(components.map((c) => c.length)).toEqual([1, 1, 1]);
    });

    test('should handle complex graph with multiple clusters', () => {
      // Cluster 1: 1-2-3
      graph.addEdge(1, 2, 0.9);
      graph.addEdge(2, 3, 0.8);
      graph.addEdge(3, 1, 0.85);

      // Cluster 2: 4-5
      graph.addEdge(4, 5, 0.7);

      // Isolated nodes
      graph.addNode(6);
      graph.addNode(7);

      const components = graph.findConnectedComponents(0.5);

      expect(components.length).toBe(4);

      // Sort components by first element for consistent comparison
      const sortedComponents = components
        .map((c) => c.sort())
        .sort((a, b) => a[0] - b[0]);

      expect(sortedComponents[0]).toEqual([1, 2, 3]);
      expect(sortedComponents[1]).toEqual([4, 5]);
      expect(sortedComponents[2]).toEqual([6]);
      expect(sortedComponents[3]).toEqual([7]);
    });
  });

  describe('Edge filtering', () => {
    test('should filter edges by weight', () => {
      graph.addEdge(1, 2, 0.9);
      graph.addEdge(2, 3, 0.3);
      graph.addEdge(3, 4, 0.7);
      graph.addEdge(4, 5, 0.2);

      expect(graph.edgeCount).toBe(4);

      graph.filterEdgesByWeight(0.5);

      expect(graph.edgeCount).toBe(2);
      expect(graph.getEdgeWeight(1, 2)).toBe(0.9);
      expect(graph.getEdgeWeight(3, 4)).toBe(0.7);
      expect(graph.getEdgeWeight(2, 3)).toBeUndefined();
      expect(graph.getEdgeWeight(4, 5)).toBeUndefined();
    });

    test('should return self for chaining', () => {
      graph.addEdge(1, 2, 0.9);
      const result = graph.filterEdgesByWeight(0.5);

      expect(result).toBe(graph);
    });
  });

  describe('Graph cloning', () => {
    test('should create independent copy', () => {
      graph.addEdge(1, 2, 0.8);
      graph.addEdge(2, 3, 0.7);

      const clone = graph.clone();

      expect(clone.nodeCount).toBe(graph.nodeCount);
      expect(clone.edgeCount).toBe(graph.edgeCount);

      // Modify original
      graph.addEdge(3, 4, 0.6);

      // Clone should not be affected
      expect(clone.nodeCount).toBe(3);
      expect(clone.edgeCount).toBe(2);
      expect(graph.nodeCount).toBe(4);
      expect(graph.edgeCount).toBe(3);
    });

    test('should preserve edge weights', () => {
      graph.addEdge(1, 2, 0.8);
      graph.addEdge(2, 3, 0.7);

      const clone = graph.clone();

      expect(clone.getEdgeWeight(1, 2)).toBe(0.8);
      expect(clone.getEdgeWeight(2, 3)).toBe(0.7);
    });
  });

  describe('Edge cases', () => {
    test('should handle empty graph', () => {
      expect(graph.nodeCount).toBe(0);
      expect(graph.edgeCount).toBe(0);
      expect(graph.getNodeIds()).toEqual([]);
      expect(graph.getEdges()).toEqual([]);
      expect(graph.findConnectedComponents(0)).toEqual([]);
    });

    test('should handle self-loops gracefully', () => {
      graph.addEdge(1, 1, 0.5);

      // Self-loop should be added
      expect(graph.getEdgeWeight(1, 1)).toBe(0.5);
      expect(graph.nodeCount).toBe(1);
    });

    test('should handle large graphs efficiently', () => {
      // Create a graph with 100 nodes
      for (let i = 0; i < 100; i++) {
        graph.addNode(i);
        if (i > 0) {
          graph.addEdge(i - 1, i, 0.5 + Math.random() * 0.5);
        }
      }

      expect(graph.nodeCount).toBe(100);
      expect(graph.edgeCount).toBe(99);

      const components = graph.findConnectedComponents(0.5);
      expect(components.length).toBeGreaterThan(0);
    });
  });

  function referenceAverageLinkage(
    graph: WeightedGraph,
    threshold: number,
    getScore: (a: number, b: number) => number,
    canMerge?: (clusterA: number[], clusterB: number[]) => boolean
  ): number[][] {
    let clusters: number[][] = graph.getNodeIds().map((id) => [id]);

    const meanScore = (a: number[], b: number[]): number => {
      let total = 0;
      let count = 0;
      for (const idA of a) {
        for (const idB of b) {
          total += getScore(idA, idB);
          count++;
        }
      }
      return count === 0 ? 0 : total / count;
    };

    while (clusters.length > 1) {
      let bestI = -1;
      let bestJ = -1;
      let bestMean = -1;

      for (let i = 0; i < clusters.length; i++) {
        for (let j = i + 1; j < clusters.length; j++) {
          if (canMerge && !canMerge(clusters[i], clusters[j])) {
            continue;
          }
          const mean = meanScore(clusters[i], clusters[j]);
          if (mean > bestMean) {
            bestMean = mean;
            bestI = i;
            bestJ = j;
          }
        }
      }

      if (bestI === -1 || bestMean < threshold) {
        break;
      }

      const merged = [...clusters[bestI], ...clusters[bestJ]];
      clusters = clusters.filter(
        (_, index) => index !== bestI && index !== bestJ
      );
      clusters.push(merged);
    }

    return clusters;
  }

  function mulberry32(seed: number): () => number {
    return () => {
      let t = (seed += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  describe('findAverageLinkageClusters', () => {
    test('matches reference on random graphs with blocked pairs', () => {
      const rng = mulberry32(42);
      for (let trial = 0; trial < 50; trial++) {
        const g = new WeightedGraph();
        const nodeCount = 3 + Math.floor(rng() * 12);
        for (let i = 0; i < nodeCount; i++) {
          g.addNode(i);
        }
        const scores = new Map<string, number>();
        for (let i = 0; i < nodeCount; i++) {
          for (let j = i + 1; j < nodeCount; j++) {
            scores.set(`${i},${j}`, rng());
          }
        }
        const getScore = (a: number, b: number) => {
          const [x, y] = a < b ? [a, b] : [b, a];
          return scores.get(`${x},${y}`) ?? 0;
        };
        const blockedPairs = new Set<string>();
        for (let i = 0; i < nodeCount; i++) {
          for (let j = i + 1; j < nodeCount; j++) {
            if (rng() < 0.15) {
              blockedPairs.add(`${i},${j}`);
            }
          }
        }
        const canMerge = (a: number[], b: number[]) => {
          for (const idA of a) {
            for (const idB of b) {
              const [x, y] = idA < idB ? [idA, idB] : [idB, idA];
              if (blockedPairs.has(`${x},${y}`)) {
                return false;
              }
            }
          }
          return true;
        };
        const threshold = 0.2 + rng() * 0.5;
        const ref = referenceAverageLinkage(g, threshold, getScore, canMerge);
        const opt = g.findAverageLinkageClusters(threshold, getScore, canMerge);
        expect(opt).toEqual(ref);
      }
    });

    test('matches reference when scores tie at eighths', () => {
      const rng = mulberry32(7);
      for (let trial = 0; trial < 30; trial++) {
        const g = new WeightedGraph();
        const nodeCount = 4 + Math.floor(rng() * 10);
        for (let i = 0; i < nodeCount; i++) {
          g.addNode(i);
        }
        const scores = new Map<string, number>();
        for (let i = 0; i < nodeCount; i++) {
          for (let j = i + 1; j < nodeCount; j++) {
            const eighth = Math.floor(rng() * 9);
            scores.set(`${i},${j}`, eighth / 8);
          }
        }
        const getScore = (a: number, b: number) => {
          const [x, y] = a < b ? [a, b] : [b, a];
          return scores.get(`${x},${y}`) ?? 0;
        };
        const threshold = Math.floor(rng() * 5) / 8;
        const ref = referenceAverageLinkage(g, threshold, getScore);
        const opt = g.findAverageLinkageClusters(threshold, getScore);
        expect(opt).toEqual(ref);
      }
    });
  });
});
