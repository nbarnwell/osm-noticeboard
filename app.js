import { createApp } from './createApp.js';

const port = 3000;

const app = createApp({
    adminUsername: process.env.ADMIN_USERNAME,
    adminPassword: process.env.ADMIN_PASSWORD,
    backgroundImagesDir: process.env.BACKGROUND_IMAGES_DIR
});

app.listen(port, () => {
    console.log(`Server is running on http://localhost:${port} -----------------------------------------------------------`);
});
