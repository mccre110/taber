// Copyright 2024
// Graph data structure and algorithms for tab clustering

export interface Edge {
  from: number;
  to: number;
  weight: number;
}

export interface GraphNode {
  id: number;
  edges: Map<number, number>; // neighborId -> weight
}

/**
 * Weighted undirected graph for representing tab similarities
 */
export class WeightedGraph {
  private nodes: Map<number, GraphNode>;

  constructor() {
    this.nodes = new Map();
  }

  /**
   * Adds a node to the graph
   * @param nodeId The node ID to add
   */
  addNode(nodeId: number): void {
    if (!this.nodes.has(nodeId)) {
      this.nodes.set(nodeId, {
        id: nodeId,
        edges: new Map(),
      });
    }
  }

  /**
   * Adds an edge between two nodes (undirected)
   * @param from First node ID
   * @param to Second node ID
   * @param weight Edge weight (similarity score)
   */
  addEdge(from: number, to: number, weight: number): void {
    // Ensure both nodes exist
    this.addNode(from);
    this.addNode(to);

    // Add undirected edge (both directions)
    const fromNode = this.nodes.get(from)!;
    const toNode = this.nodes.get(to)!;

    fromNode.edges.set(to, weight);
    toNode.edges.set(from, weight);
  }

  /**
   * Removes a node and all its edges
   * @param nodeId Node to remove
   */
  removeNode(nodeId: number): void {
    const node = this.nodes.get(nodeId);
    if (!node) return;

    // Remove edges from other nodes pointing to this node
    for (const neighborId of node.edges.keys()) {
      const neighbor = this.nodes.get(neighborId);
      if (neighbor) {
        neighbor.edges.delete(nodeId);
      }
    }

    // Remove the node
    this.nodes.delete(nodeId);
  }

  /**
   * Removes an edge between two nodes
   * @param from First node ID
   * @param to Second node ID
   */
  removeEdge(from: number, to: number): void {
    const fromNode = this.nodes.get(from);
    const toNode = this.nodes.get(to);

    if (fromNode) {
      fromNode.edges.delete(to);
    }
    if (toNode) {
      toNode.edges.delete(from);
    }
  }

  /**
   * Gets the weight of an edge
   * @param from First node ID
   * @param to Second node ID
   * @returns Weight or undefined if edge doesn't exist
   */
  getEdgeWeight(from: number, to: number): number | undefined {
    const node = this.nodes.get(from);
    return node?.edges.get(to);
  }

  /**
   * Gets all edges in the graph
   * @returns Array of edges
   */
  getEdges(): Edge[] {
    const edges: Edge[] = [];
    const seen = new Set<string>();

    for (const node of this.nodes.values()) {
      for (const [neighborId, weight] of node.edges.entries()) {
        // Create consistent key to avoid duplicates (since graph is undirected)
        const [id1, id2] = [node.id, neighborId].sort((a, b) => a - b);
        const key = `${id1}-${id2}`;

        if (!seen.has(key)) {
          seen.add(key);
          edges.push({ from: node.id, to: neighborId, weight });
        }
      }
    }

    return edges;
  }

  /**
   * Gets all node IDs in the graph
   * @returns Array of node IDs
   */
  getNodeIds(): number[] {
    return Array.from(this.nodes.keys());
  }

  /**
   * Gets neighbors of a node
   * @param nodeId Node ID
   * @returns Array of neighbor IDs
   */
  getNeighbors(nodeId: number): number[] {
    const node = this.nodes.get(nodeId);
    return node ? Array.from(node.edges.keys()) : [];
  }

  /**
   * Gets the number of nodes in the graph
   */
  get nodeCount(): number {
    return this.nodes.size;
  }

  /**
   * Gets the number of edges in the graph
   */
  get edgeCount(): number {
    return this.getEdges().length;
  }

  /**
   * Finds connected components using BFS
   * Edges below the threshold are ignored
   * @param threshold Minimum weight for edges to be considered
   * @returns Array of connected components (each is an array of node IDs)
   */
  findConnectedComponents(threshold: number = 0): number[][] {
    const visited = new Set<number>();
    const components: number[][] = [];

    for (const nodeId of this.nodes.keys()) {
      if (visited.has(nodeId)) continue;

      // BFS to find all nodes in this component
      const component: number[] = [];
      const queue: number[] = [nodeId];
      visited.add(nodeId);

      while (queue.length > 0) {
        const currentId = queue.shift()!;
        component.push(currentId);

        const node = this.nodes.get(currentId)!;
        for (const [neighborId, weight] of node.edges.entries()) {
          // Only follow edges above threshold
          if (weight >= threshold && !visited.has(neighborId)) {
            visited.add(neighborId);
            queue.push(neighborId);
          }
        }
      }

      components.push(component);
    }

    return components;
  }

  /**
   * Filters the graph to only include edges above a threshold
   * Modifies the graph in place
   * @param threshold Minimum weight for edges to keep
   * @returns This graph (for chaining)
   */
  filterEdgesByWeight(threshold: number): WeightedGraph {
    for (const node of this.nodes.values()) {
      const edgesToRemove: number[] = [];

      for (const [neighborId, weight] of node.edges.entries()) {
        if (weight < threshold) {
          edgesToRemove.push(neighborId);
        }
      }

      for (const neighborId of edgesToRemove) {
        node.edges.delete(neighborId);
      }
    }

    return this;
  }

  /**
   * Average-linkage clustering: merge the two clusters whose mean pairwise
   * score is highest, and only while that mean meets the threshold.
   * Must-link pairs merge first, even when their score is below the threshold.
   */
  findAverageLinkageClusters(
    threshold: number,
    getScore: (a: number, b: number) => number,
    canMerge?: (clusterA: number[], clusterB: number[]) => boolean,
    mustMerge?: (clusterA: number[], clusterB: number[]) => boolean
  ): number[][] {
    const ids = this.getNodeIds();
    const n = ids.length;
    if (n === 0) {
      return [];
    }

    const sums = new Float64Array(n * n);
    const blocked = new Uint8Array(n * n);
    const members = ids.map((id) => [id]);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        sums[i * n + j] = sums[j * n + i] = getScore(ids[i], ids[j]);
        if (canMerge && !canMerge(members[i], members[j])) {
          blocked[i * n + j] = blocked[j * n + i] = 1;
        }
      }
    }
    let active = ids.map((_, i) => i);
    while (active.length > 1) {
      let bestX = -1;
      let bestY = -1;
      let bestMean = -1;
      for (let x = 0; x < active.length; x++) {
        const i = active[x];
        const sizeI = members[i].length;
        for (let y = x + 1; y < active.length; y++) {
          const j = active[y];
          if (blocked[i * n + j]) {
            continue;
          }
          const linked = mustMerge?.(members[i], members[j]) ?? false;
          const mean = linked
            ? Number.POSITIVE_INFINITY
            : sums[i * n + j] / (sizeI * members[j].length);
          if (mean > bestMean) {
            bestMean = mean;
            bestX = x;
            bestY = y;
          }
        }
      }
      if (
        bestX === -1 ||
        (bestMean < threshold && bestMean !== Number.POSITIVE_INFINITY)
      ) {
        break;
      }
      const i = active[bestX];
      const j = active[bestY];
      members[i] = [...members[i], ...members[j]];
      for (const k of active) {
        if (k === i || k === j) {
          continue;
        }
        sums[i * n + k] = sums[k * n + i] = sums[i * n + k] + sums[j * n + k];
        blocked[i * n + k] = blocked[k * n + i] =
          blocked[i * n + k] | blocked[j * n + k];
      }
      active = active.filter((_, x) => x !== bestX && x !== bestY);
      active.push(i);
    }
    return active.map((i) => members[i]);
  }

  /**
   * Creates a copy of the graph
   * @returns New WeightedGraph instance with same structure
   */
  clone(): WeightedGraph {
    const newGraph = new WeightedGraph();

    for (const [nodeId, node] of this.nodes.entries()) {
      newGraph.addNode(nodeId);
      for (const [neighborId, weight] of node.edges.entries()) {
        // Only add edge once (from smaller to larger ID to avoid duplicates)
        if (nodeId < neighborId) {
          newGraph.addEdge(nodeId, neighborId, weight);
        }
      }
    }

    return newGraph;
  }
}
