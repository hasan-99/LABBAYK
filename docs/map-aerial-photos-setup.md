# Aerial photos on the map picker (optional)

OpenStreetMap has few buildings drawn in many Rif Dimashq areas, so the plain map shows roads but not houses. The picker can
switch to aerial photos (button «صور جوية», top right of the map). It needs a free Mapbox public token:

1. Create a free account at https://www.mapbox.com and copy the **default public token** (starts with `pk.`).
2. Give it to the build as an environment variable, then make a new build:
   ```
   eas env:create --name EXPO_PUBLIC_MAPBOX_TOKEN --value pk.xxxxx --environment production --visibility sensitive
   ```
   (repeat for `preview`/`development` if you build those).
3. Without the token the button is not shown and nothing else changes.

Notes: aerial tiles are heavier than the vector map (they load only when the button is tapped); Mapbox's free tier is limited
per month and their attribution (shown on the map) is required.
