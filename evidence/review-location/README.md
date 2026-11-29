# Revisión de ubicación y comparación del MVP

Las capturas posteriores muestran la rama en ejecución local con los agregados y geometrías públicas
de la corrida v5, dataset fused-v1.4.0. La primera captura proviene del paquete de revisión docente.

| Escenario | Evidencia |
| --- | --- |
| Cercado de Lima, 2011 y 2024, laborables de 18 a 24 h | [Antes](comparar-cercado-antes.png) · [Después](comparar-cercado-despues.png) |
| Cercado de Lima y Miraflores, 2024 | [Zonas en un periodo](comparar-zonas-2024.png) |
| Ate, filtro distrital y selección de Central | [Vías críticas](vias-criticas-ate.png) |
| Central, Ate, 2023 y 2024 | [Una vía entre años](comparar-via-central.png) |
| Jose Carlos Mariategui, Ate y San Juan de Lurigancho, 2023 | [Dos tramos homónimos](comparar-vias-homonimas.png) |
| Ate, celda F49-C40 y campos históricos disponibles | [Detalle y referencia en el mapa](mapa-ate-detalle.png) |

## Valores verificados

- **Cercado de Lima (150101).** En los cortes laborables de 18 a 24 h, el índice de la misma corrida
  pasa de 91,834 a 59,8044, un cambio de −32,0296 puntos antes de redondear. CENACOM registra 29 casos
  en 2011, con todas las severidades y distrito de la comisaría. ONSV registra 2 en 2024, en siniestros
  con peatones y al menos una víctima fatal. Las coberturas difieren. La serie anual muestra el hueco
  2018–2020 y cobertura parcial de CENACOM en enero–junio de 2017.
  [Respuesta publicada](https://raplm-api.onrender.com/api/v1/comparisons?mode=temporal&unit_type=district&unit_id=150101&period_ids=2011-wd-1824,2024-wd-1824)
- **Ate, celda `F49-C40`.** En `2024-wd-1824`, ONSV aporta un evento asignado a la celda, subtipo
  atropello, severidad fatal. El índice es 76,9972. Cerca de −12,00849, −76,84327 la geometría vial
  publicada permite mostrar Jose Carlos Mariategui como referencia del mapa. El agregado público
  carece de detalle individual para relacionar ese registro con la vía.
  [Respuesta publicada](https://raplm-api.onrender.com/api/v1/risk?unit_type=cell&unit_id=F49-C40&period_id=2024-wd-1824)
- **Central, Ate (`150103:CENTRAL`).** El tramo mide 20,746 km. ONSV aporta 11 eventos asignados en
  2023 y 6 en 2024, considerando todas las franjas. El artefacto público permite estos totales anuales.
  [Respuesta publicada](https://raplm-api.onrender.com/api/v1/corridors?district_ids=150103&limit=2000&min_events=0)
- **Tramos homónimos.** En 2023, ONSV asigna un evento a cada tramo de Jose Carlos Mariategui en
  Ate (`150103:JOSE CARLOS MARIATEGUI`) y San Juan de Lurigancho (`150132:JOSE CARLOS MARIATEGUI`).
  La comparación conserva ID distrital, geometría y longitud por separado.
  [Respuesta publicada](https://raplm-api.onrender.com/api/v1/corridors?district_ids=150103,150132&limit=2000&min_events=0)

## Validación local

- Ruff, 137 pruebas de Python con PostgreSQL 17 y PostGIS, TypeScript, 13 pruebas de Vitest y build de producción.
- 14 recorridos Playwright. Las vistas nuevas usaron la aplicación local y, para las capas publicadas,
  se reprodujeron los agregados v5 o se hicieron consultas de solo lectura a los recursos públicos del MVP.
- Revisión adicional en Chromium de mapas sincronizados, teclado, móvil, referencia de Ate, CSV
  filtrado y navegación al modo Vías. Una base con casos sintéticos verificó el medio evento en un
  cruce, los subtipos vacíos, el detalle distrital sin calle y la diferencia entre un cero cubierto y
  un corte sin datos.

La publicación de los casos individuales y del cruce año × día × franja × subtipo requiere los
artefactos fusionados y armonizados originales. El entorno de revisión tuvo acceso a los agregados públicos.
La prueba del detalle nuevo y el cruce conjunto usa datos sintéticos. Las instrucciones para
regenerar y publicar localmente están en el [contrato](../../docs/api/contract.md).
