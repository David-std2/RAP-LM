// Each test is one critical scenario of the test plan (docs/pruebas/plan-de-pruebas.md).
import { expect, test, type Page } from "@playwright/test";

async function ready(page: Page) {
  await page.goto("/");
  await expect(page.getByText(/Dataset v[\d.]+, corrida|Datos de ejemplo/)).toBeVisible();
  await expect(page.locator(".leaflet-overlay-pane path").first()).toBeAttached();
}

async function clickUnit(page: Page, index: number) {
  await page.locator(".leaflet-overlay-pane path").nth(index).dispatchEvent("click");
}

test("E2E-01 RF-01 RF-07: map shows every unit of the scope with legend and active period", async ({ page }) => {
  await ready(page);
  const paths = await page.locator(".leaflet-overlay-pane path").count();
  expect(paths).toBeGreaterThan(2800); // 2,899 cells + 43 district outlines
  await expect(page.getByLabel("Leyenda del mapa")).toContainText("Sin resultado, no equivale a bajo");
  await expect(page.locator(".statusbar")).toContainText("Periodo:");
});

test("E2E-02 RF-03 HU-11: changing the period updates map and status together", async ({ page }) => {
  await ready(page);
  const req = page.waitForRequest((r) => r.url().includes("/api/v1/risk") && r.url().includes("period_id=2021-"));
  await page.getByLabel("Año", { exact: true }).selectOption("2021");
  await req;
  await expect(page.locator(".statusbar")).toContainText("2021");
});

test("E2E-03 RF-02 RF-08 HU-06 HU-07 HU-23: zone panel with risk, network series, record and provenance", async ({ page }) => {
  await ready(page);
  await clickUnit(page, 1500);
  const panel = page.getByLabel("Panel de zona");
  await expect(panel).toContainText("Riesgo estimado");
  await expect(panel).toContainText("La red año a año");
  await expect(panel).toContainText("Atropellos registrados");
  await expect(panel).toContainText("Frente al contexto");
  await panel.getByText("Procedencia y limitaciones").click();
  await expect(panel).toContainText("Fuentes del periodo");
  await panel.getByRole("button", { name: "Cerrar panel" }).click();
  await expect(panel).toContainText("Seleccione una zona en el mapa");
});

test("E2E-04 RF-04 HU-13 HU-16: level filter applies and clears in one action", async ({ page }) => {
  await ready(page);
  const req = page.waitForRequest((r) => r.url().includes("levels=high"));
  const chip = page.getByRole("button", { name: /^Alto/ });
  await chip.click();
  await req;
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/Mostrando alto en los 43 distritos/)).toBeVisible();
  await page.getByRole("button", { name: "Quitar filtros" }).click();
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  const district = page.getByLabel("Filtrar por distrito");
  await district.fill("Miraflores");
  await expect(page.getByText(/Mostrando todos los niveles en Miraflores/)).toBeVisible();
  await page.getByRole("button", { name: "Quitar filtros" }).click();
  await expect(district).toHaveValue("");
  await expect(page.getByRole("button", { name: "Quitar filtros" })).toHaveCount(0);
});

test("E2E-05 RF-05 HU-17: compare two districts in the same period", async ({ page }) => {
  await ready(page);
  await page.getByRole("button", { name: "Comparar" }).first().click();
  await page.getByRole("radio", { name: "Distrito" }).click();
  await page.getByLabel("Añadir distrito").selectOption({ label: "Ate" });
  await page.getByLabel("Añadir distrito").selectOption({ label: "Miraflores" });
  const table = page.getByRole("table").filter({ hasText: "Dif. índice con A" });
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(page.getByText("Mismo periodo, corrida y escala")).toBeVisible();
});

test("E2E-06 RF-06 HU-20: compare one district between two periods", async ({ page }) => {
  await ready(page);
  await page.getByRole("button", { name: "Comparar" }).first().click();
  await page.getByRole("radio", { name: "Zona entre periodos" }).click();
  await page.getByRole("radio", { name: "Distrito" }).click();
  await page.locator("#temporal-unit").selectOption({ label: "Ate" });
  await expect(page.getByText(/Índice estimado:.*puntos/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Serie anual del índice" })).toBeVisible();
});

test("E2E-07 RF-08 HU-24..HU-26: methodology lists sources, variables, limitations and evaluation", async ({ page }) => {
  await ready(page);
  await page.getByRole("button", { name: "Metodología y fuentes" }).click();
  await expect(page.getByRole("heading", { name: /^\d+\s*Fuentes$/ })).toBeVisible();
  await expect(page.getByText("No incorporada").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: /^\d+\s*Limitaciones$/ })).toBeVisible();
});

test("E2E-09 RM-01 RM-05 D-17: model view shows architecture, out-of-sample evaluation, horizons and ablation", async ({ page }) => {
  await ready(page);
  await page.getByRole("button", { name: "Modelo" }).click();
  await expect(page.getByRole("heading", { name: /^\d+\s*Arquitectura$/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^\d+\s*Evaluación fuera de muestra$/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^\d+\s*Pronóstico a varios años$/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^\d+\s*Aporte de cada componente$/ })).toBeVisible();
  await expect(page.getByText("Precisión promedio, masa ubicada")).toBeVisible();
});

test("E2E-10 D-09: critical streets view ranks streets and opens a street detail", async ({ page }) => {
  await ready(page);
  await page.getByRole("button", { name: "Vías críticas" }).click();
  const first = page.getByLabel("Detalle de vías críticas").locator("tbody button").first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page.getByRole("heading", { name: "Atropellos asignados por año" })).toBeVisible();
  await expect(first).toBeVisible();
  await page.getByRole("button", { name: "Comparar esta vía" }).click();
  await expect(page.getByRole("radio", { name: "Vías", exact: true })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Una vía entre años" })).toBeChecked();
});

test("E2E-11 D-09: recorded density, continuous heat view and Grad-CAM layer", async ({ page }) => {
  await ready(page);
  await page.getByRole("radio", { name: /Atropellos registrados/ }).click();
  await expect(page.getByText("Atropellos registrados por km²")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Calor", exact: true })).toHaveCount(0);
  await page.getByRole("radio", { name: /Riesgo estimado/ }).click();
  await page.getByRole("radio", { name: "Calor" }).click();
  await expect(page.getByLabel("Mapa de calor continuo")).toBeVisible();
  await page.getByRole("radio", { name: /Atropellos registrados/ }).click();
  await expect(page.getByLabel("Mapa de calor continuo")).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "Malla 1 km" })).toBeChecked();
  await page.getByRole("radio", { name: "Distritos" }).click();
  await page.getByRole("radio", { name: /Grad-CAM/ }).click();
  await page.locator(".leaflet-overlay-pane path").nth(10).dispatchEvent("click");
  await expect(page.getByText(/Celdas que más pesaron en la estimación/)).toBeVisible();
});

test("E2E-08 analyst ranking exports CSV with run and scope", async ({ page }) => {
  await ready(page);
  await page.getByRole("button", { name: "Análisis" }).click();
  await expect(page.getByRole("table").locator("tbody tr").first()).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar CSV" }).click();
  const file = await download;
  const text = await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
  expect(text).toContain("# RAP-LM export; run ");
  expect(text).toContain("risk_index");
});

test("E2E-12 D-11: forecast view with ranking, ensemble range and 2024 validation", async ({ page }) => {
  await ready(page);
  await page.getByRole("button", { name: "Pronóstico" }).click();
  await expect(page.getByRole("heading", { name: /Riesgo esperado en \d{4}/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Fiabilidad" })).toBeVisible();
  const first = page.getByLabel("Detalle del pronóstico").locator("table").nth(1).locator("tbody tr").first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page.getByLabel("Detalle del pronóstico").locator("tbody tr.on")).toHaveCount(1);
});


test("E2E-13 D-16: switch chained forecast years and compare with preceding year", async ({ page }) => {
  await ready(page);
  await page.getByRole("button", { name: "Pronóstico" }).click();
  await expect(page.getByRole("heading", { name: "Riesgo esperado en 2025" })).toBeVisible();
  for (const year of [2026, 2027]) {
    await page.getByRole("radio", { name: String(year), exact: true }).click();
    await expect(page.getByRole("heading", { name: "Riesgo esperado en " + year })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Mayor aumento frente a " + (year - 1) })).toBeVisible();
    await expect(page.getByText(/No se ha validado este horizonte/)).toBeVisible();
    await expect(page.getByLabel("Detalle del pronóstico").locator("tbody tr").first()).toBeVisible();
  }
  await page.getByRole("radio", { name: "2025", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Mayor aumento frente a 2024" })).toBeVisible();
  await expect(page.getByText(/No se ha validado este horizonte/)).toHaveCount(0);
});

test("E2E-14: Cercado 2011/2024 separates observation coverage and synchronizes the maps", async ({ page }) => {
  await ready(page);
  await page.getByRole("button", { name: "Comparar", exact: true }).click();
  await page.getByRole("radio", { name: "Zona entre periodos" }).click();
  await page.getByRole("radio", { name: "Distrito", exact: true }).click();
  await page.locator("#temporal-unit").selectOption("150101");
  await page.getByLabel("Año", { exact: true }).nth(0).selectOption("2011");
  await page.getByLabel("Año", { exact: true }).nth(1).selectOption("2024");
  await expect(page.getByText(/Índice estimado: .*puntos/)).toBeVisible();
  await expect(page.getByText(/CENACOM, todas las severidades/)).toBeVisible();
  await expect(page.getByText(/ONSV, siniestros con peatones/)).toBeVisible();
  await expect(page.getByText(/Los conteos observados tienen fuentes y coberturas distintas/)).toBeVisible();
  await expect(page.getByText(/Años sin datos: 2018, 2019, 2020/)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Atropellos registrados · misma cobertura/ })).toHaveCount(0);
  const maps = page.locator(".twin-maps .leaflet-control-scale-line");
  await page.getByRole("application", { name: "Mapa del periodo A" }).getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(async () => {
    const [a, b] = await maps.allTextContents();
    return !!a && a === b;
  }).toBe(true);
});
