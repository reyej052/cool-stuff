// ---------------- BASIC NAV / PAGE SWITCHING ------------------

window.addEventListener("DOMContentLoaded", () => {
  const navItems = Array.from(document.querySelectorAll(".nav-item"));
  const pages = Array.from(document.querySelectorAll(".page"));
  let trendInitialized = false;

  function showPage(pageId) {
    pages.forEach((page) => {
      page.classList.toggle("visible", page.id === pageId);
    });

    navItems.forEach((item) => {
      item.classList.toggle("active", item.dataset.page === pageId);
    });

    window.location.hash = pageId;

    if (pageId === "trend" && !trendInitialized) {
      trendInitialized = true;
      initTrendViz();
    }
  }

  function handleNavActivate(item) {
    const target = item.dataset.page;
    if (!target) return;
    if (!document.getElementById(target)) return;
    showPage(target);
  }

  navItems.forEach((item) => {
    item.addEventListener("click", () => handleNavActivate(item));
    item.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handleNavActivate(item);
      }
    });
  });

  const hash = window.location.hash.replace("#", "");
  const initialPage = hash || "intro";
  if (document.getElementById(initialPage)) {
    showPage(initialPage);
  } else {
    showPage("intro");
  }
});

// ---------------- TREND VIZ WITH D3 ---------------------------

function initTrendViz() {
  const DATA_FILE = "NYC_Dog_Licensing_Dataset_20251113.csv";

  const chartContainer = document.getElementById("trendChart");
  const nameChipsEl = document.getElementById("nameChips");
  const searchInput = document.getElementById("nameSearch");
  const searchResultsEl = document.getElementById("searchResults");

  if (!chartContainer) {
    console.warn("Trend chart container not found");
    return;
  }

  const rect = chartContainer.getBoundingClientRect();
  const width = rect.width || 600;
  const height = chartContainer.clientHeight || 360;

  const margin = { top: 30, right: 40, bottom: 40, left: 55 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;

  const svg = d3
    .select(chartContainer)
    .append("svg")
    .attr("width", width)
    .attr("height", height);

  // gradient background FIRST
  const defs = svg.append("defs");
  const grad = defs
    .append("linearGradient")
    .attr("id", "chartBgGrad")
    .attr("x1", "0%")
    .attr("x2", "100%")
    .attr("y1", "0%")
    .attr("y2", "100%");
  grad.append("stop").attr("offset", "0%").attr("stop-color", "#181b2c");
  grad.append("stop").attr("offset", "100%").attr("stop-color", "#05060c");

  svg
    .append("rect")
    .attr("x", 1)
    .attr("y", 1)
    .attr("width", width - 2)
    .attr("height", height - 2)
    .attr("rx", 18)
    .attr("fill", "url(#chartBgGrad)");

  // chart group ON TOP
  const g = svg
    .append("g")
    .attr("transform", `translate(${margin.left},${margin.top})`);

  const xScale = d3.scaleLinear().range([0, innerWidth]);
  const yScale = d3.scaleLinear().range([innerHeight, 0]);

  const colorScale = d3
    .scaleOrdinal()
    .range(["#ffb84d", "#63d471", "#6ab5ff", "#ff6f91", "#ffd166"]);

  const xAxisGroup = g
    .append("g")
    .attr("class", "axis axis--x")
    .attr("transform", `translate(0, ${innerHeight})`);

  const yAxisGroup = g.append("g").attr("class", "axis axis--y");
  const gridGroup = g.append("g").attr("class", "grid");
  const lineGroup = g.append("g").attr("class", "lines");
  const dotsGroup = g.append("g").attr("class", "dots");

  // vertical hover line
  const hoverLine = g
    .append("line")
    .attr("class", "hover-line")
    .attr("stroke", "#ffffff")
    .attr("stroke-width", 1)
    .attr("stroke-dasharray", "4 3")
    .style("opacity", 0);

  // tooltip
  const tooltip = d3
    .select(chartContainer)
    .append("div")
    .attr("class", "trend-tooltip");

  let allCountsByNameYear; // Map(name -> Map(year -> count))
  let allTotals;           // [{name,total}]
  let selectedNames = [];
  let yearsExtent;

  // ---------- LOAD DATA -------------------------------------

  d3.csv(DATA_FILE, (d) => {
    const name = (d.AnimalName || "").trim().toUpperCase();
    const year = +d["Extract Year"];
    if (!name || isNaN(year)) return null;
    return { name, year };
  }).then((rows) => {
    rows = rows.filter(Boolean);
    if (!rows.length) {
      console.warn("No valid rows in CSV");
      return;
    }

    allCountsByNameYear = d3.rollup(
      rows,
      (v) => v.length,
      (d) => d.name,
      (d) => d.year
    );

    allTotals = Array.from(allCountsByNameYear, ([name, yearMap]) => ({
      name,
      total: d3.sum(Array.from(yearMap.values())),
    })).sort((a, b) => d3.descending(a.total, b.total));

    const allYears = Array.from(
      d3.rollup(
        rows,
        () => true,
        (d) => d.year
      ).keys()
    );
    yearsExtent = d3.extent(allYears);

    // initial: top 3 names
    selectedNames = allTotals.slice(0, 3).map((d) => d.name);
    colorScale.domain(selectedNames);

    updateChips();
    updateSearchResults("");
    renderLines();

    // overlay for mouse events
    g.append("rect")
      .attr("class", "overlay")
      .attr("width", innerWidth)
      .attr("height", innerHeight)
      .attr("fill", "transparent")
      .on("mousemove", handleMouseMove)
      .on("mouseleave", handleMouseLeave);
  }).catch((err) => {
    console.error("Error loading CSV:", err);
  });

  // ---------- DATA HELPERS ----------------------------------

  function getSeriesForSelected() {
    return selectedNames.map((name) => {
      const yearMap = allCountsByNameYear.get(name);
      if (!yearMap) return { name, values: [] };
      const values = Array.from(yearMap, ([year, count]) => ({
        year: +year,
        count,
      })).sort((a, b) => a.year - b.year);
      return { name, values };
    });
  }

  // ---------- RENDER LINES ----------------------------------

  function renderLines() {
    const series = getSeriesForSelected();

    const allYearsInSeries = d3.merge(
      series.map((s) => s.values.map((v) => v.year))
    );
    const allCountsInSeries = d3.merge(
      series.map((s) => s.values.map((v) => v.count))
    );

    const xDomain =
      allYearsInSeries.length > 0 ? d3.extent(allYearsInSeries) : yearsExtent;
    const yMax = allCountsInSeries.length > 0 ? d3.max(allCountsInSeries) : 10;

    xScale.domain(xDomain);
    yScale.domain([0, yMax * 1.1]);

    const xAxis = d3
      .axisBottom(xScale)
      .tickFormat(d3.format("d"))
      .ticks(Math.min(8, xDomain[1] - xDomain[0] + 1));

    const yAxis = d3
      .axisLeft(yScale)
      .ticks(6)
      .tickFormat((d) => (d >= 1000 ? `${(d / 1000).toFixed(1)}k` : d));

    xAxisGroup.call(xAxis);
    yAxisGroup.call(yAxis);

    const yGrid = d3
      .axisLeft(yScale)
      .ticks(6)
      .tickSize(-innerWidth)
      .tickFormat("");
    gridGroup.call(yGrid);

    const lineGen = d3
      .line()
      .x((d) => xScale(d.year))
      .y((d) => yScale(d.count))
      .curve(d3.curveCatmullRom.alpha(0.6));

    const nameToColor = (name) => colorScale(name);

    const lineSel = lineGroup
      .selectAll(".trend-line")
      .data(series, (d) => d.name);

    lineSel
      .enter()
      .append("path")
      .attr("class", "trend-line")
      .attr("fill", "none")
      .attr("stroke-width", 2.4)
      .attr("stroke-linecap", "round")
      .attr("opacity", 0)
      .attr("stroke", (d) => nameToColor(d.name))
      .attr("d", (d) => lineGen(d.values))
      .transition()
      .duration(450)
      .attr("opacity", 1);

    lineSel
      .transition()
      .duration(400)
      .attr("stroke", (d) => nameToColor(d.name))
      .attr("d", (d) => lineGen(d.values));

    lineSel
      .exit()
      .transition()
      .duration(200)
      .attr("opacity", 0)
      .remove();

    const flatPoints = d3.merge(
      series.map((s) =>
        s.values.map((v) => ({
          ...v,
          name: s.name,
        }))
      )
    );

    const dotSel = dotsGroup
      .selectAll(".trend-dot")
      .data(flatPoints, (d) => d.name + d.year);

    dotSel
      .enter()
      .append("circle")
      .attr("class", "trend-dot")
      .attr("r", 3.5)
      .attr("fill", (d) => nameToColor(d.name))
      .attr("cx", (d) => xScale(d.year))
      .attr("cy", (d) => yScale(d.count))
      .attr("opacity", 0)
      .transition()
      .duration(400)
      .attr("opacity", 1);

    dotSel
      .transition()
      .duration(350)
      .attr("cx", (d) => xScale(d.year))
      .attr("cy", (d) => yScale(d.count))
      .attr("fill", (d) => nameToColor(d.name));

    dotSel
      .exit()
      .transition()
      .duration(200)
      .attr("opacity", 0)
      .remove();
  }

  // ---------- HOVER ----------------------------------------

  function handleMouseMove(event) {
    if (!selectedNames.length) return;

    const [mx] = d3.pointer(event);
    const yearRaw = xScale.invert(mx);
    const yearRounded = Math.round(yearRaw);

    const series = getSeriesForSelected();
    const pointsAtYear = [];

    series.forEach((s) => {
      const v = s.values.find((d) => d.year === yearRounded);
      if (v) pointsAtYear.push({ ...v, name: s.name });
    });

    if (!pointsAtYear.length) {
      tooltip.style("opacity", 0);
      hoverLine.style("opacity", 0);
      return;
    }

    const xPos = xScale(yearRounded);
    hoverLine
      .style("opacity", 0.8)
      .attr("x1", xPos)
      .attr("x2", xPos)
      .attr("y1", 0)
      .attr("y2", innerHeight);

    const maxPoint = pointsAtYear.reduce((a, b) =>
      a.count > b.count ? a : b
    );

    const tooltipHtml =
      `<strong>${yearRounded}</strong><br>` +
      pointsAtYear
        .map(
          (p) =>
            `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${colorScale(
              p.name
            )};margin-right:4px;"></span>${p.name}: ${p.count}`
        )
        .join("<br>");

    tooltip
      .html(tooltipHtml)
      .style("opacity", 1)
      .style("left", `${xPos + margin.left + 14}px`)
      .style("top", `${yScale(maxPoint.count) + margin.top - 10}px`);
  }

  function handleMouseLeave() {
    hoverLine.style("opacity", 0);
    tooltip.style("opacity", 0);
  }

  // ---------- CHIPS + SEARCH -------------------------------

  function updateChips() {
    nameChipsEl.innerHTML = "";
    selectedNames.forEach((name) => {
      const chip = document.createElement("div");
      chip.className = "name-chip";

      const colorDot = document.createElement("span");
      colorDot.className = "name-chip-color";
      colorDot.style.background = colorScale(name);

      const label = document.createElement("span");
      label.textContent = name;

      const close = document.createElement("span");
      close.className = "name-chip-remove";
      close.textContent = "✕";
      close.addEventListener("click", () => removeName(name));

      chip.appendChild(colorDot);
      chip.appendChild(label);
      chip.appendChild(close);
      nameChipsEl.appendChild(chip);
    });
  }

  function addName(name) {
    name = name.toUpperCase();
    if (!allCountsByNameYear.has(name)) return;

    if (!selectedNames.includes(name)) {
      if (selectedNames.length >= 3) {
        selectedNames.shift();
      }
      selectedNames.push(name);
      colorScale.domain(selectedNames);
      updateChips();
      renderLines();
    }
  }

  function removeName(name) {
    if (selectedNames.length <= 1) return; // keep at least one
    selectedNames = selectedNames.filter((n) => n !== name);
    colorScale.domain(selectedNames);
    updateChips();
    renderLines();
  }

  function updateSearchResults(query) {
    const q = query.trim().toUpperCase();
    if (!q) {
      searchResultsEl.style.display = "none";
      searchResultsEl.innerHTML = "";
      return;
    }

    const matches = allTotals
      .map((d) => d.name)
      .filter((name) => name.includes(q))
      .slice(0, 12);

    if (!matches.length) {
      searchResultsEl.style.display = "none";
      searchResultsEl.innerHTML = "";
      return;
    }

    searchResultsEl.innerHTML = "";
    matches.forEach((name) => {
      const item = document.createElement("div");
      item.className = "search-result-item";
      item.textContent = name;
      item.addEventListener("click", () => {
        addName(name);
        searchInput.value = "";
        updateSearchResults("");
      });
      searchResultsEl.appendChild(item);
    });
    searchResultsEl.style.display = "block";
  }

  searchInput.addEventListener("input", (e) => {
    updateSearchResults(e.target.value);
  });

  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.value.trim()) {
      addName(e.target.value.trim());
      searchInput.value = "";
      updateSearchResults("");
    }
  });
}
