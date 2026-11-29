# Product Map geography

- The 4096 × 2048 basemap, country and subdivision boundaries, urban extents and regional roads are derived from [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/), public domain.
- The regional vector basemap uses the same Natural Earth land, lake and administrative geometries. Its coordinates are stored in a ten-degree tile index and drawn at the current zoom.
- The four `*-streets.json` files derive from © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). These JSON files are the machine-readable extracts used by the application. They contain only local street and building geometries around the pre-existing city markers. Each extract was retrieved from the OpenStreetMap API on 27 November 2026 and clipped to the available source area.
- City imagery represents geographic context. The coordinates of business and product records retain their underlying country or city precision.
