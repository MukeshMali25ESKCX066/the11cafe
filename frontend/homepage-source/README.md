# Homepage source

This standalone React/Vite project is the editable source for the cafe homepage.
Its build output is written to `../public/homepage`, which the main frontend
serves at the root route. During development, it reuses static assets from the
main frontend's `../public` folder.

To update the deployed homepage bundle:

```bash
npm ci
npm run build
```

Then build the main frontend from its directory:

```bash
cd ..
npm run build
```
