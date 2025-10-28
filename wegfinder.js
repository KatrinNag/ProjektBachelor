class KlinikumWegfinder {
    constructor() {
		
		this.isAdmin = false;

        // Glättung: 0 = aus, 1..3 = stärker
        this.smoothIterations = 3;

        // Infobutton
        this.infoVisible = false;
        this.infoToggleBtn = null;


        this.pathfinder = new DijkstraPathfinder();

        // Datencontainer
        this.destinations = [];
        this.wayPoints = [];
        this.wayConnections = [];
        this.svgElement = null;
        this.routeOverlay = null;

        // Routing-State
        this.selectedDestination = null;
        this.currentRoute = null;

        // -------------------------
        // KONFIGURATION
        // -------------------------
        this.wayGroupId = 'g6510';      // Wegenetz-Gruppe der SVG

        // Startpunkte zur Auswahl 
        this.startCandidates = [
            { svgId: 'g30040', name: 'Infopoint' },  // Standard
            { svgId: 'g25812', name: 'ELKI - Gesundheitszentrum für Kinder, Jugendliche & Frauen' },
            { svgId: 'g25780', name: 'Hintereingang CMZ' },
        ];
        this.currentStartSvgId = this.startCandidates[0].svgId;
        this.startPoint = null; // {x,y,name,svgId}

        // Gebäude-/Ziel-Mapping
        this.buildingMapping = {
            'g30040': 'Information',
            'g25772': 'Ver- & Entsorgungszentrum (VEZ)',
            'g25780': 'Hintereingang CMZ',
            'g25788': 'Nuklearmedizin & Endokrinologie, PET-CT Zentrum',
            'g25338': 'Wäscherei',
            'g25884': 'Psychiatrie & Psychotherapie',
            'g25860': 'Hals-, Nase- & Ohrenheilkunde',
            'g25310': 'Krankenanstaltdirektorium',
            'g25848': 'Augenheilkunde & Optometrie',
            'g25828': 'Mund-, Kiefer- & Gesichtschirurgie / Physikalische Medizin',
            'g25844': 'KABEG Management-Technik',
            'g25764': 'Institut für Strahlentherapie/Radioonkologie',
            'g25748': 'Dermatologie & Venerologie / ZISOP',
            'g25836': 'Lungenabteilung – Isolierstation & TB-Station',
            'g25812': 'ELKI - Gesundheitszentrum für Kinder, Jugendliche & Frauen',
            'g25282': 'Institut für Pathologie',
            'g25820': 'Zentrum für Altersmedizin',
            'g25324': 'KABEG Management-Verwaltung',
            'g25892': 'KABEG Bildungscampus'
        };

        // Geometrie/Sampling
        this.snapThresholdPx = 5; //abweichung Wege - je höher desto genau -> derzeit 5 beste
        this.connectRadiusPx = 300; //300
        this.sampleStepPx    = 3; //3

        // Start
        this.init();
		

    }

    async init() {
        try {
            this.setupOverlay();
            await this.loadSVGData();
            this.syncOverlayToSVG();
            this.extractWayNetwork();
            this.extractStartAndDestinations();

            this.buildGraph();
            this.setupEventListeners();
            this.populateDestinationDropdown();
            this.populateStartDropdown();

            this.hideLoading();
            this.updateStatus('Bereit - Wählen Sie ein Ziel');
        } catch (err) {
            this.handleError(err);
        }
    }

    // === Overlay / SVG Laden ========================================

	// SVG transparent über Karte legen
    setupOverlay() {
        this.routeOverlay = document.getElementById('routeOverlay');
        if (!this.routeOverlay) {
            const mapContainer = document.getElementById('mapContainer');
            this.routeOverlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            this.routeOverlay.setAttribute('id', 'routeOverlay');
            this.routeOverlay.setAttribute('viewBox', '0 0 100 100');
            this.routeOverlay.setAttribute('preserveAspectRatio', 'xMidYMid meet');
            Object.assign(this.routeOverlay.style, {
                position: 'absolute', top: '0', left: '0',
                width: '100%', height: '100%', pointerEvents: 'none', zIndex: '10'
            });
            mapContainer.appendChild(this.routeOverlay);
        }
    }

    async loadSVGData() {
        const response = await fetch('karte.svg');
        if (!response.ok) throw new Error(`SVG nicht gefunden (Status: ${response.status})`);
        const svgText = await response.text();
        const parser = new DOMParser();
        this.svgElement = parser.parseFromString(svgText, 'image/svg+xml').documentElement;
    }

	//gleiche Größe SVG und Karte
    syncOverlayToSVG() {
        if (!this.svgElement || !this.routeOverlay) return;
        const vb = this.svgElement.getAttribute('viewBox');
        if (vb) this.routeOverlay.setAttribute('viewBox', vb);
        else {
            const w = parseFloat(this.svgElement.getAttribute('width') || 100);
            const h = parseFloat(this.svgElement.getAttribute('height') || 100);
            this.routeOverlay.setAttribute('viewBox', `0 0 ${w} ${h}`);
        }
        this.routeOverlay.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    }

    // === Matrix-/Transform-Helfer ===================================

	//um alle SVG elemente verarbeiten und bearbeiten zu können
	//Bachelorarbeit - Kapitel? -> lokale SVG Koordinaten in globale Daten umrechnen .. wieso weshalb warum .. 
    matMul(m1, m2) { return [
        m1[0]*m2[0] + m1[2]*m2[1],
        m1[1]*m2[0] + m1[3]*m2[1],
        m1[0]*m2[2] + m1[2]*m2[3],
        m1[1]*m2[2] + m1[3]*m2[3],
        m1[0]*m2[4] + m1[2]*m2[5] + m1[4],
        m1[1]*m2[4] + m1[3]*m2[5] + m1[5]
    ];}
    matIdentity(){ return [1,0,0,1,0,0]; }
    matTranslate(tx,ty){ return [1,0,0,1,tx||0,ty||0]; }
    matScale(sx,sy){ if(sy==null) sy=sx; return [sx,0,0,sy,0,0]; }
    matRotate(a,cx=0,cy=0){
        const r=a*Math.PI/180, c=Math.cos(r), s=Math.sin(r);
        let m=this.matIdentity();
        m=this.matMul(m,this.matTranslate(cx,cy));
        m=this.matMul(m,[c,s,-s,c,0,0]);
        m=this.matMul(m,this.matTranslate(-cx,-cy));
        return m;
    }
    applyMat(m,x,y){ return { x: m[0]*x + m[2]*y + m[4], y: m[1]*x + m[3]*y + m[5] }; }
    parseTransform(str){
        if(!str) return this.matIdentity();
        let m=this.matIdentity();
        const re=/(matrix|translate|scale|rotate)\s*\(([^)]+)\)/g; let t;
        while((t=re.exec(str))){
            const k=t[1], n=t[2].split(/[\s,]+/).map(parseFloat);
            if(k==='matrix'&&n.length===6) m=this.matMul(m,n);
            if(k==='translate') m=this.matMul(m,this.matTranslate(n[0]||0,n[1]||0));
            if(k==='scale') m=this.matMul(m,this.matScale(n[0]||1,n[1]||n[0]||1));
            if(k==='rotate'){
                if(n.length===1) m=this.matMul(m,this.matRotate(n[0]||0));
                else if(n.length>=3) m=this.matMul(m,this.matRotate(n[0]||0,n[1]||0,n[2]||0));
            }
        }
        return m;
    }
    getCumulativeTransform(el){
        let m=this.matIdentity(), cur=el;
        while(cur && cur!==this.svgElement.parentNode){
            if(cur.getAttribute){
                const t=cur.getAttribute('transform');
                if(t) m=this.matMul(this.parseTransform(t), m);
            }
            cur=cur.parentNode;
        }
        return m;
    }

    // === Sampling/Densify ===========================================

	//SVG Wege in Menge von Punkte zerlegen für mathematische Auswertungen -> Djikstra benötigt das
	//Pfade werden als Liste von Punkten wiedergegeben
	//Bachelorarbeit -Kapitel?
    densifySegment(p1,p2,step=this.sampleStepPx){
        const pts=[], dx=p2.x-p1.x, dy=p2.y-p1.y, dist=Math.hypot(dx,dy);
        const n=Math.max(1,Math.floor(dist/step));
        for(let i=0;i<=n;i++){ const t=i/n; pts.push({x:p1.x+t*dx,y:p1.y+t*dy}); }
        return pts;
    }
    samplePathPoints(el,step=this.sampleStepPx){
        const d=el.getAttribute('d'); if(!d) return [];
        const p=document.createElementNS('http://www.w3.org/2000/svg','path');
        p.setAttribute('d', d);
        const len=p.getTotalLength();
        const N=Math.max(2,Math.min(2000,Math.ceil(len/step)));
        const pts=[];
        for(let i=0;i<=N;i++){ const pt=p.getPointAtLength((i/N)*len); pts.push({x:pt.x,y:pt.y}); }
        return pts;
    }

    // === Wegenetz-Extraktion ========================================
	
	//aus SVG Wegenetz bauen, in Punkte zerlegen - global SVG Koordinaten transformieren, zu Knoten zusammenfügen
    extractWayNetwork() {
        this.wayPoints = [];
        this.wayConnections = [];

        const wayGroup = this.svgElement.querySelector(`#${this.wayGroupId}`);
        if (!wayGroup) { console.error(`Wegenetz-Gruppe #${this.wayGroupId} nicht gefunden!`); return; }

        const elements = wayGroup.querySelectorAll('path, line, polyline, polygon');
        let pointId = 10000;

        elements.forEach(el => {
            const basePts = this.extractRawPoints(el);
            if (basePts.length < 2) return;

            const M = this.getCumulativeTransform(el);
            const pts = basePts.map(p => this.applyMat(M, p.x, p.y));

            const pathWaypoints = [];
            pts.forEach(p => {
                let existing = this.findNearbyWaypoint(p.x, p.y, this.snapThresholdPx);
                if (!existing) {
                    existing = { id: pointId++, x: p.x, y: p.y, name: `WP_${pointId}` };
                    this.wayPoints.push(existing);
                }
                pathWaypoints.push(existing);
            });

            for (let i = 0; i < pathWaypoints.length - 1; i++) {
                const a = pathWaypoints[i], b = pathWaypoints[i+1];
                const exists = this.wayConnections.find(c =>
                    (c.from===a.id && c.to===b.id) || (c.from===b.id && c.to===a.id)
                );
                if (!exists) this.wayConnections.push({
                    from: a.id, to: b.id, distance: this.calculateDistance(a,b)
                });
            }
        });
    }

    extractRawPoints(el){
        const tag=el.tagName.toLowerCase(); const pts=[];
        try{
            if(tag==='line'){
                const x1=parseFloat(el.getAttribute('x1')||0),
                      y1=parseFloat(el.getAttribute('y1')||0),
                      x2=parseFloat(el.getAttribute('x2')||0),
                      y2=parseFloat(el.getAttribute('y2')||0);
                return this.densifySegment({x:x1,y:y1},{x:x2,y:y2});
            }
            if(tag==='polyline'||tag==='polygon'){
                const list=(el.getAttribute('points')||'').trim().split(/\s+/)
                    .map(p=>p.split(',').map(parseFloat))
                    .filter(([x,y])=>!isNaN(x)&&!isNaN(y))
                    .map(([x,y])=>({x,y}));
                for(let i=0;i<list.length-1;i++){ pts.push(...this.densifySegment(list[i],list[i+1])); }
                if(tag==='polygon' && list.length>2) pts.push(...this.densifySegment(list.at(-1),list[0]));
                return pts;
            }
            if(tag==='path'){ return this.samplePathPoints(el); }
        }catch(e){ console.warn('Punkte-Parsing-Fehler:', e); }
        return pts;
    }

    // === Start + Ziele ==============================================

    extractStartAndDestinations() {
        // Startpunkte vorbereiten
        this.startPointsBySvg = {};
        for (const s of this.startCandidates) {
            const el = this.svgElement.querySelector(`#${s.svgId}`);
            if (!el) continue;
            const c = this.getElementCenterTransformed(el);
            if (c) this.startPointsBySvg[s.svgId] = { ...s, x: c.x, y: c.y };
        }
        // aktuellen Start setzen (Standard Haupteingang)
        this.setStartBySvgId(this.currentStartSvgId);

        // Ziele ermitteln
        this.destinations = [];
        let id = 100;
        for (const [svgId, name] of Object.entries(this.buildingMapping)) {
            const el = this.svgElement.querySelector(`#${svgId}`);
            if (!el) continue;
            const c = this.getElementCenterTransformed(el);
            if (!c) continue;
            this.destinations.push({ id: id++, name, x: c.x, y: c.y, svgId });
        }
    }

    setStartBySvgId(svgId){
        const s = this.startPointsBySvg?.[svgId];
        if (s) {
            this.currentStartSvgId = svgId;
            this.startPoint = { name: s.name, x: s.x, y: s.y, svgId };
            // Falls bereits ein Ziel gewählt ist, Route neu zeichnen
            if (this.selectedDestination) this.showRoute();
        } else {
            console.warn(`Startpunkt ${svgId} nicht gefunden – fallback auf Standard.`);
        }
    }

    getElementCenterTransformed(el) {
        const shapes = el.querySelectorAll('path, rect, line, polyline, polygon, circle, ellipse');
        let minX=+Infinity,minY=+Infinity,maxX=-Infinity,maxY=-Infinity;
        const push=(p)=>{ if(isNaN(p.x)||isNaN(p.y))return;
            if(p.x<minX)minX=p.x; if(p.y<minY)minY=p.y; if(p.x>maxX)maxX=p.x; if(p.y>maxY)maxY=p.y; };
        const handle=(s)=>{
            const tag=s.tagName.toLowerCase();
            const M=this.getCumulativeTransform(s);
            if(tag==='rect'){
                const x=parseFloat(s.getAttribute('x')||0), y=parseFloat(s.getAttribute('y')||0);
                const w=parseFloat(s.getAttribute('width')||0), h=parseFloat(s.getAttribute('height')||0);
                [[x,y],[x+w,y],[x,y+h],[x+w,y+h]].forEach(([px,py])=>push(this.applyMat(M,px,py)));
            } else if(tag==='line'){
                const x1=parseFloat(s.getAttribute('x1')||0), y1=parseFloat(s.getAttribute('y1')||0);
                const x2=parseFloat(s.getAttribute('x2')||0), y2=parseFloat(s.getAttribute('y2')||0);
                [[x1,y1],[x2,y2]].forEach(([px,py])=>push(this.applyMat(M,px,py)));
            } else if(tag==='polyline'||tag==='polygon'){
                (s.getAttribute('points')||'').trim().split(/\s+/).forEach(pair=>{
                    const [px,py]=pair.split(',').map(parseFloat);
                    if(!isNaN(px)&&!isNaN(py)) push(this.applyMat(M,px,py));
                });
            } else if(tag==='circle'||tag==='ellipse'){
                const cx=parseFloat(s.getAttribute('cx')||0), cy=parseFloat(s.getAttribute('cy')||0);
                const rx=parseFloat(tag==='circle'?s.getAttribute('r'):s.getAttribute('rx'))||0;
                const ry=parseFloat(tag==='circle'?s.getAttribute('r'):s.getAttribute('ry'))||0;
                [[cx-rx,cy],[cx+rx,cy],[cx,cy-ry],[cx,cy+ry]].forEach(([px,py])=>push(this.applyMat(M,px,py)));
            } else if(tag==='path'){
                this.extractRawPoints(s).forEach(p=>push(this.applyMat(M,p.x,p.y)));
            }
        };
        if (shapes.length===0 && /^(path|rect|line|polyline|polygon|circle|ellipse)$/i.test(el.tagName)) handle(el);
        else shapes.forEach(handle);
        if (minX===+Infinity) return null;
        return { x:(minX+maxX)/2, y:(minY+maxY)/2 };
    }

    // === Smoothing ===================================================

    smoothPolyline(points, iterations=this.smoothIterations){
        if(!points || points.length<3 || iterations<=0) return points;
        let pts = points.map(p=>({x:p.x,y:p.y}));
        for(let k=0;k<iterations;k++){
            const out=[pts[0]];
            for(let i=0;i<pts.length-1;i++){
                const p=pts[i], q=pts[i+1];
                const Q={x:0.75*p.x+0.25*q.x,y:0.75*p.y+0.25*q.y};
                const R={x:0.25*p.x+0.75*q.x,y:0.25*p.y+0.75*q.y};
                out.push(Q,R);
            }
            out.push(pts.at(-1));
            pts=out;
        }
        return pts;
    }

    // === Utilities ===================================================

    findNearbyWaypoint(x,y,threshold=this.snapThresholdPx){
        return this.wayPoints.find(wp=>this.calculateDistance({x,y},wp)<=threshold);
    }
    findNearestWaypoint(point,maxDistance=this.connectRadiusPx){
        let best=null,bestD=Infinity;
        for(const wp of this.wayPoints){
            const d=this.calculateDistance(point,wp);
            if(d<bestD && d<=maxDistance){ best=wp; bestD=d; }
        }
        if(best){ console.log(`Nächster Wegpunkt: ${best.id} (${Math.round(bestD)}px)`); }
        return best;
    }
    calculateDistance(a,b){ const dx=b.x-a.x, dy=b.y-a.y; return Math.hypot(dx,dy); }

    // === Graph =======================================================

    buildGraph(){
        this.pathfinder.clear();
        this.wayPoints.forEach(wp=>this.pathfinder.addNode(wp.id, wp.x, wp.y, wp.name));
        this.wayConnections.forEach(c=>this.pathfinder.addEdge(c.from, c.to, c.distance));
    }

    // === UI/Interaktion =============================================

    setupEventListeners() {
        const destDropdown = document.getElementById('destinationSelect');
        const startDropdown = document.getElementById('startSelect');
        const showBtn  = document.getElementById('showRouteBtn');
		
	// Mini-Export - Admin Export
	const adminExportBtn = document.getElementById('adminExportBtn');
	const miniLogin      = document.getElementById('miniLogin');
	const miniPwd        = document.getElementById('miniPwd');
	const miniGo         = document.getElementById('miniGo');
	const miniCancel     = document.getElementById('miniCancel');
	const miniMsg        = document.getElementById('miniMsg');

	if (adminExportBtn) adminExportBtn.addEventListener('click', () => {
	  if (miniLogin) miniLogin.style.display = 'flex';
	  if (miniPwd) { miniPwd.value = ''; miniPwd.focus(); }
	  if (miniMsg) miniMsg.textContent = '';
	});
	if (miniCancel) miniCancel.addEventListener('click', () => {
	  if (miniLogin) miniLogin.style.display = 'none';
	});

	if (miniGo) miniGo.addEventListener('click', async () => {
	  try{
    const pwd = miniPwd?.value || '';
    const res = await fetch('export_last30_csv.php', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({password: pwd})
    });
    if (!res.ok) {
      const txt = await res.text();
      if (miniMsg) miniMsg.textContent = 'Login fehlgeschlagen';
      throw new Error('HTTP ' + res.status + ' ' + txt);
    }
    // Download triggern
    const blob = await res.blob();
    const url  = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'zugriffe_last30.csv';
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    if (miniLogin) miniLogin.style.display = 'none';
  } catch(e){
    console.warn('Export error:', e);
  }
});


		// Account & Login
		const adminPwd      = document.getElementById('adminPwd');


        // Ziel
        destDropdown.addEventListener('change', (e) => {
            const destId = parseInt(e.target.value);
            this.selectedDestination = this.destinations.find(d => d.id === destId) || null;
            if (this.selectedDestination) this.showRoute();
        });

        // Start
        startDropdown.addEventListener('change', (e) => {
            const svgId = e.target.value;
            this.setStartBySvgId(svgId);
        });

        showBtn.addEventListener('click', () => this.showRoute());
		
	// Export-Button
		const exportBtn   = document.getElementById('exportBtn');
		const exportType  = document.getElementById('exportType');
		const exportStart = document.getElementById('exportStart');
		const exportEnd   = document.getElementById('exportEnd');

		if (exportBtn) {
		  exportBtn.addEventListener('click', () => {
			const t = exportType?.value || 'raw';
			const s = exportStart?.value || '';
			const e = exportEnd?.value || '';
			const params = new URLSearchParams();
			params.set('type', t);
			if (s) params.set('start', s);
			if (e) params.set('end', e);
			// Download triggern
			window.location.href = 'export_csv.php?' + params.toString();
		  });
		}

        // Details-Button
        this.infoToggleBtn = document.getElementById('infoToggleBtn');
        if (this.infoToggleBtn) {
            this.infoToggleBtn.addEventListener('click', () => this.toggleInfo());
            this.infoToggleBtn.style.display = 'none'; // erst sichtbar, wenn Route existiert
        }
		
		 // QR-Code
		  const qrBtn = document.getElementById('qrBtn');
		  const qrCloseBtn = document.getElementById('qrCloseBtn');
		  const qrDownloadBtn = document.getElementById('qrDownloadBtn');
		  if (qrBtn) qrBtn.addEventListener('click', () => this.openQrModal());
		  if (qrCloseBtn) qrCloseBtn.addEventListener('click', () => this.closeQrModal());
}

	//Dropdown für Ziele - soll noch in DB übernommen werden
    populateDestinationDropdown() {
        const dropdown = document.getElementById('destinationSelect');
        dropdown.innerHTML = '<option value="">-- Ziel wählen oder eintippen --</option>';

        const categories = {
            'Medizinische Zentren': [
				'Information',
                'Nuklearmedizin & Endokrinologie, PET-CT Zentrum',
                'ELKI - Gesundheitszentrum für Kinder, Jugendliche & Frauen',
                'Zentrum für Altersmedizin',
                'Dermatologie & Venerologie / ZISOP'
            ],
            'Fachabteilungen': [
                'Psychiatrie & Psychotherapie',
                'Hals-, Nase- & Ohrenheilkunde',
                'Augenheilkunde & Optometrie',
                'Mund-, Kiefer- & Gesichtschirurgie / Physikalische Medizin',
                'Lungenabteilung – Isolierstation & TB-Station'
            ],
            'Institute': [
                'Institut für Strahlentherapie/Radioonkologie',
                'Institut für Pathologie'
            ],
            'Verwaltung & Service': [
                'Krankenanstaltdirektorium',
                'KABEG Management-Technik',
                'KABEG Management-Verwaltung',
                'KABEG Bildungscampus',
                'Ver- & Entsorgungszentrum (VEZ)',
                'Wäscherei'
            ]
        };

        for (const [category, names] of Object.entries(categories)) {
            const optgroup = document.createElement('optgroup');
            optgroup.label = category;

            names.forEach(name => {
                const dest = this.destinations.find(d => d.name === name);
                if (dest) {
                    const option = document.createElement('option');
                    option.value = dest.id;
                    option.textContent = dest.name;
                    optgroup.appendChild(option);
                }
            });
            if (optgroup.children.length > 0) dropdown.appendChild(optgroup);
        }
    }

    populateStartDropdown() {
        const startDropdown = document.getElementById('startSelect');
        startDropdown.innerHTML = '';
        this.startCandidates.forEach(s => {
            const found = this.startPointsBySvg?.[s.svgId];
            const opt = document.createElement('option');
            opt.value = s.svgId;
            opt.textContent = s.name + (found ? '' : ' (nicht im Plan)');
            if (s.svgId === this.currentStartSvgId) opt.selected = true;
            startDropdown.appendChild(opt);
        });
    }
	



    // === Routenberechnung & Zeichnen ================================

    showRoute() {
        		
		// QR-Button sichtbar machen
		const qrBtn = document.getElementById('qrBtn');
		if (qrBtn) qrBtn.style.display = 'inline-block';


        // Verbindung Start/Ziel → Wegenetz
        const startWP = this.findNearestWaypoint(this.startPoint, this.connectRadiusPx);
        const destWP  = this.findNearestWaypoint(this.selectedDestination, this.connectRadiusPx);

        if (!startWP || !destWP) {
            this.updateStatus('Kein Zugang zum Wegenetz (Start/Ziel zu weit entfernt).', 'error');
            return;
        }

        const result = this.pathfinder.findShortestPath(startWP.id, destWP.id);
        if (!result || !result.path || result.path.length < 2) {
            this.updateStatus('Keine Route im Wegenetz gefunden!', 'error'); return;
        }

        const netDistance = result.distance;
        const connStart = this.calculateDistance(this.startPoint, startWP);
        const connEnd   = this.calculateDistance(this.selectedDestination, destWP);
        this.currentRoute = {
            ...result,
            totalDistance: netDistance + connStart + connEnd,
            startWP, destWP
        };

        this.drawRoute();
        const meters = Math.round(this.currentRoute.totalDistance * 0.5);
		
		this.logAccess({
		  start_svg_id: this.startPoint.svgId,
		  start_name  : this.startPoint.name,
		  dest_svg_id : this.selectedDestination.svgId,
		  dest_name   : this.selectedDestination.name,
		  distance_m  : meters,
		  duration_min: Math.ceil(meters / 80),
		  route_nodes : this.currentRoute.nodes?.length || 0
		}).catch(err => console.warn('Logging failed:', err));
		
		
		// Details-Button freischalten/aktualisieren
        if (this.infoToggleBtn) {
            this.infoToggleBtn.style.display = 'inline-block';
            this.updateInfoToggleButton();
        }
    }

    drawRoute() {
        if (!this.currentRoute || !this.routeOverlay) return;
        this.clearRouteDisplay();
        const info = document.getElementById('routeInfo'); if (info) info.style.display = 'none';

        let nodes = this.currentRoute.nodes;
        nodes = this.smoothPolyline(nodes);

        // Hauptroute
        let d = 'M ';
        nodes.forEach((n, i) => { d += (i === 0 ? `${n.x},${n.y}` : ` L ${n.x},${n.y}`); });

        const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        pathEl.setAttribute('d', d);
        pathEl.setAttribute('fill', 'none');
        pathEl.setAttribute('stroke', '#ff0000');
        pathEl.setAttribute('stroke-width', '4');
        pathEl.setAttribute('stroke-linecap', 'round');
        pathEl.setAttribute('stroke-linejoin', 'round');
        pathEl.setAttribute('opacity', '0.9');
        pathEl.style.filter = 'drop-shadow(0 2px 4px rgba(0,0,0,0.3))';
        this.routeOverlay.appendChild(pathEl);

        // Anschlussstücke
        const mkLine = (x1,y1,x2,y2)=>{
            const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            l.setAttribute('x1',x1); l.setAttribute('y1',y1);
            l.setAttribute('x2',x2); l.setAttribute('y2',y2);
            l.setAttribute('stroke','#666'); l.setAttribute('stroke-width','2'); l.setAttribute('opacity','0.7');
            this.routeOverlay.appendChild(l);
        };
        mkLine(this.startPoint.x, this.startPoint.y, nodes[0].x, nodes[0].y);
        mkLine(nodes.at(-1).x, nodes.at(-1).y, this.selectedDestination.x, this.selectedDestination.y);

        // Marker
        const mkCircle=(x,y,fill)=>{
            const c=document.createElementNS('http://www.w3.org/2000/svg','circle');
            c.setAttribute('cx',x); c.setAttribute('cy',y); c.setAttribute('r','10');
            c.setAttribute('fill',fill); c.setAttribute('stroke','#fff'); c.setAttribute('stroke-width','3');
            this.routeOverlay.appendChild(c);
        };
        mkCircle(this.startPoint.x, this.startPoint.y, '#27ae60');
        mkCircle(this.selectedDestination.x, this.selectedDestination.y, '#e74c3c');

        // Info-Button-Text aktualisieren
        this.updateInfoToggleButton();
    }

    clearRouteDisplay() {
        this.infoVisible = false;
        this.updateInfoToggleButton();
        if (this.routeOverlay) this.routeOverlay.innerHTML = '';
    }

    toggleInfo() {
        const info = document.getElementById('routeInfo');
        if (!info) return;
        this.infoVisible = !this.infoVisible;
        info.style.display = this.infoVisible ? 'block' : 'none';
        if (this.infoVisible) this.showRouteInfo();
        this.updateInfoToggleButton();
    }

    updateInfoToggleButton() {
        if (!this.infoToggleBtn) return;
        const meters = this.currentRoute ? Math.round(this.currentRoute.totalDistance * 0.5) : null;
        const suffix = meters ? ` (${meters} m)` : '';
        this.infoToggleBtn.textContent = (this.infoVisible ? 'Details ausblenden' : 'Details einblenden') + suffix;
        this.infoToggleBtn.style.display = this.currentRoute ? 'inline-block' : 'none';
    }

    showRouteInfo() {
        if (!this.currentRoute || !this.selectedDestination) return;
        const info = document.getElementById('routeInfo');
        const det  = document.getElementById('routeDetails');
        info.style.display = 'block';

        const meters   = Math.round(this.currentRoute.totalDistance * 0.5);
        const walkTime = Math.ceil(meters / 80);

        det.innerHTML = `
            <div style="margin-bottom:8px;"><strong>Von:</strong> ${this.startPoint?.name ?? 'Start'}</div>
            <div style="margin-bottom:8px;"><strong>Nach:</strong> ${this.selectedDestination.name}</div>
            <div style="margin-bottom:8px;"><strong>Gehzeit:</strong> ca. ${walkTime} Minuten</div>
            <div><strong>Route:</strong> Kürzester Weg </div>
        `;
    }

   
	//Zugriffe loggen
		async logAccess(payload) {
	  try {
		const res = await fetch('log_route.php', {   
		  method: 'POST',
		  headers: {'Content-Type': 'application/json'},
		  body: JSON.stringify(payload)
		});
		if (!res.ok) throw new Error('HTTP ' + res.status);
		const json = await res.json();
		if (!json.ok) throw new Error(json.error || 'UNKNOWN');
		console.log('Logged route id', json.id);
	  } catch (e) {
		console.warn('Log error:', e); 
	  }
	}
	buildShareUrl() {
	  const url = new URL(window.location.href);
	  url.searchParams.set('start', this.startPoint?.svgId ?? this.currentStartSvgId);
	  url.searchParams.set('dest', this.selectedDestination?.svgId ?? '');
	  if (this.currentRoute) {
		const meters = Math.round(this.currentRoute.totalDistance * 0.5);
		url.searchParams.set('m', meters);
	  }
	  return url.toString();
	}

	//QR Code öffnen
	openQrModal() {
	  if (!window.QRCode) {
		alert('QRCode-Bibliothek nicht geladen.');
		return;
	  }
	  const modal = document.getElementById('qrModal');
	  const box = document.getElementById('qrContainer');
	  const urlEl = document.getElementById('qrUrl');
	  if (!modal || !box) return;

	  // bereinigen & erzeugen
	  box.innerHTML = '';
	  const shareUrl = this.buildShareUrl();
	  new QRCode(box, { text: shareUrl, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M });

	  if (urlEl) urlEl.textContent = shareUrl;
	  modal.style.display = 'flex';
	}

	closeQrModal() {
	  const modal = document.getElementById('qrModal');
	  if (modal) modal.style.display = 'none';
	}

    // === Status & Fehler ============================================
	//debug feature
    updateStatus(message, type = 'info') {
        const bar = document.getElementById('statusBar');
        bar.textContent = message;
        bar.className = 'status-bar ' + type;
        if (type !== 'info') setTimeout(()=>{ bar.className='status-bar'; }, 5000);
        console.log(`[${type}] ${message}`);
    }

    handleError(error) {
        console.error(error);
        this.updateStatus('Systemfehler - siehe Konsole', 'error');
        this.hideLoading();
    }

    hideLoading() {
        const el = document.querySelector('.loading-indicator');
        if (el) el.style.display = 'none';
    }
}

// === INITIALISIERUNG ===
document.addEventListener('DOMContentLoaded', () => {
    window.wegfinder = new KlinikumWegfinder();
});
