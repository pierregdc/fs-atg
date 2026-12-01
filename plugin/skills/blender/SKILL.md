---
name: blender
description: Piloter Blender 3D (scène, objets, matériaux, scripts Python bpy, rendu PNG et export GLB/FBX/OBJ/STL) en direct sur le port TCP 9876 ou en mode headless via fs_blender.
---

# `/blender` — Pilotage 3D Blender via `fs_blender`

Utilise l’outil MCP `fs_blender` :
1. Commence par `fs_blender({ action: "status" })` pour vérifier si Blender est installé et si le pont TCP temps réel (`127.0.0.1:9876`) est connecté.
2. Si le pont temps réel n’est pas encore installé dans Blender, propose `fs_blender({ action: "install_addon" })` (installe automatiquement `fs_atg_blender_bridge.py` dans les add-ons Blender).
3. Actions disponibles : `scene_info`, `object_info`, `create_object`, `set_material`, `execute_python` (`bpy`), `viewport_screenshot`, `render` (`EEVEE`/`CYCLES`), `export` (`glb`/`gltf`/`fbx`/`obj`/`stl`).
4. Même si Blender est fermé, `execute_python`, `render` et `export` fonctionnent automatiquement en mode headless (`blender --background`).
