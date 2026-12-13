# Concert hall materials

The stage uses the 1K diffuse, OpenGL normal and roughness maps from [Wooden Floor 01](https://polyhaven.com/a/wooden_floor_01), scanned by Charlotte Baglioni and processed by Rico Cilliers for Poly Haven. These maps are [CC0](https://polyhaven.com/license) and served locally as `oak.jpg`, `oak-normal.jpg` and `oak-rough.jpg`.

## The ensemble

The casts of the concert and Seoul games share original Blender models. Run `blender -b --factory-startup -t 4 -P scripts/render-cast.py` from the project root with Blender 4.5 LTS to rebuild [portraits.glb](../common/portraits.glb). The script creates two base facial sculptures, five hair meshes, concert dress accessories and a daypack. Reduced meshes accompany the full-resolution versions for more distant players.

[cast.js](../common/cast.js) varies the face proportions, hair, skin and fabric shading. Musicians blink independently. The soloist’s mouth follows the in-game singing level. The existing [skeletal rig](../common/human.js) keeps its 56 joints, including articulated fingers and instrument hand targets. Distant audience members use the lightweight procedural crowd.
