import config from "./playwright.config.ts";

export default {
  ...config,
  projects: config.projects?.filter(({ name }) => name === "chromium").map((project) => ({
    ...project,
    use: {
      ...project.use,
      launchOptions: { args: ["--ip-address-space-overrides=127.0.0.1:3016=public"] },
    },
  })),
};
