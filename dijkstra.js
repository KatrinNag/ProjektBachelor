class DijkstraPathfinder {
    constructor() {
        this.nodes = [];
        this.edges = [];
        this.graph = new Map();
    }

    /** Fügt einen Knoten hinzu */
    addNode(id, x, y, name = null) {
        const node = {
            id: id,
            x: x,
            y: y,
            name: name || `Knoten_${id}`
        };
        this.nodes.push(node);
        this.graph.set(id, []);
        return node;
    }

    /** Fügt eine Kante zwischen zwei Knoten hinzu */
    addEdge(nodeId1, nodeId2, weight = null) {
        const node1 = this.nodes.find(n => n.id === nodeId1);
        const node2 = this.nodes.find(n => n.id === nodeId2);
        
        if (!node1 || !node2) {
            console.warn(`Knoten nicht gefunden: ${nodeId1} oder ${nodeId2}`);
            return;
        }

        //Euklidische Distanz
        if (weight === null) {
            const dx = node2.x - node1.x;
            const dy = node2.y - node1.y;
            weight = Math.sqrt(dx * dx + dy * dy);
        }

        const edge = {
            from: nodeId1,
            to: nodeId2,
            weight: weight
        };

        this.edges.push(edge);
        
        // Bidirektionale Kante
        this.graph.get(nodeId1).push({ node: nodeId2, weight: weight });
        this.graph.get(nodeId2).push({ node: nodeId1, weight: weight });
    }

    /**Dijkstra Algorithmus */
    findShortestPath(startId, endId) {
        if (!this.graph.has(startId) || !this.graph.has(endId)) {
            console.error('Start- oder Zielknoten nicht gefunden');
            return null;
        }

        // Initialisierung
        const distances = new Map();
        const previous = new Map();
        const visited = new Set();
        const queue = [];

        // Alle Distanzen auf unendlich setzen
        for (let nodeId of this.graph.keys()) {
            distances.set(nodeId, Infinity);
            previous.set(nodeId, null);
        }
        
        distances.set(startId, 0);
        queue.push({ id: startId, distance: 0 });

        while (queue.length > 0) {
            // Sortiere Queue nach Distanz
            queue.sort((a, b) => a.distance - b.distance);
            const current = queue.shift();

            if (visited.has(current.id)) continue;
            visited.add(current.id);

            // Ziel erreicht
            if (current.id === endId) {
                break;
            }

            // Untersuche Nachbarn
            const neighbors = this.graph.get(current.id);
            for (let neighbor of neighbors) {
                if (visited.has(neighbor.node)) continue;

                const newDistance = distances.get(current.id) + neighbor.weight;
                
                if (newDistance < distances.get(neighbor.node)) {
                    distances.set(neighbor.node, newDistance);
                    previous.set(neighbor.node, current.id);
                    queue.push({ id: neighbor.node, distance: newDistance });
                }
            }
        }

        // Pfad rekonstruieren
        const path = [];
        let currentNode = endId;
        
        while (currentNode !== null) {
            path.unshift(currentNode);
            currentNode = previous.get(currentNode);
        }

        if (path[0] !== startId) {
            return null; // Kein Pfad gefunden
        }

        return {
            path: path,
            distance: distances.get(endId),
            nodes: path.map(id => this.nodes.find(n => n.id === id))
        };
    }

    /** Findet den nächsten Knoten zu gegebenen Koordinaten */
    findNearestNode(x, y, maxDistance = 50) {
        let nearestNode = null;
        let minDistance = maxDistance;

        for (let node of this.nodes) {
            const dx = node.x - x;
            const dy = node.y - y;
            const distance = Math.sqrt(dx * dx + dy * dy);

            if (distance < minDistance) {
                minDistance = distance;
                nearestNode = node;
            }
        }

        return nearestNode;
    }

    /** Automatisches Erstellen von Verbindungen basierend auf Distanz*/
    autoConnectNodes(maxDistance = 100) {
        console.log(`Auto-Verbinde Knoten mit max. Distanz: ${maxDistance}`);
        
        for (let i = 0; i < this.nodes.length; i++) {
            for (let j = i + 1; j < this.nodes.length; j++) {
                const node1 = this.nodes[i];
                const node2 = this.nodes[j];
                
                const dx = node2.x - node1.x;
                const dy = node2.y - node1.y;
                const distance = Math.sqrt(dx * dx + dy * dy);
                
                if (distance <= maxDistance) {
                    // Prüfe ob Verbindung schon existiert
                    const existingEdge = this.edges.find(e => 
                        (e.from === node1.id && e.to === node2.id) ||
                        (e.from === node2.id && e.to === node1.id)
                    );
                    
                    if (!existingEdge) {
                        this.addEdge(node1.id, node2.id, distance);
                    }
                }
            }
        }
        
        console.log(`${this.edges.length} Verbindungen erstellt`);
    }

    /** Debug-Informationen ausgeben */
    debugInfo() {
        console.log('=== DIJKSTRA DEBUG INFO ===');
        console.log(`Knoten: ${this.nodes.length}`);
        console.log(`Kanten: ${this.edges.length}`);
        
        console.log('Knoten:', this.nodes.map(n => ({
            id: n.id,
            name: n.name,
            x: Math.round(n.x),
            y: Math.round(n.y)
        })));
        
        console.log('Graph-Verbindungen:');
        for (let [nodeId, connections] of this.graph) {
            if (connections.length > 0) {
                console.log(`Knoten ${nodeId}: ${connections.length} Verbindungen`);
            }
        }
    }

    /**Leert alle Daten */
    clear() {
        this.nodes = [];
        this.edges = [];
        this.graph.clear();
    }

    /**Gibt Knoten nach ID zurück */
    getNode(id) {
        return this.nodes.find(n => n.id === id);
    }

    /**Gibt alle Knoten zurück */
    getNodes() {
        return this.nodes;
    }

    /**Gibt alle Kanten zurück*/
    getEdges() {
        return this.edges;
    }
}