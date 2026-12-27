# Rules for every image batch

- Use the built-in image_gen tool, one call per image. No CLI fallback, no scripts that draw images, no placeholders.
- If image generation is unavailable or a usage limit is hit, stop, and report exactly which files are missing.
- Skip any file that already exists. Create only the listed files; change nothing else in the project.
- Match the approved look: open `assets/source/concepts/cab.png` and `assets/source/concepts/station.png` first.
- No logos, brand marks, watermarks or readable lettering in any script. Signs and screens stay blank.
- Look at each result. Regenerate once if it breaks its brief, then move on and note the problem.
- Finish with a list of saved paths, pixel sizes and any problems.
