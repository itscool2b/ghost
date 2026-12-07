import { index, type RouteConfig, route } from "@react-router/dev/routes";
export default [
  index("pages/home.tsx"),
  route("download", "pages/download.tsx"),
  route("privacy", "pages/privacy.tsx"),
  route("terms", "pages/terms.tsx"),
  route("changelog", "pages/changelog.tsx"),
  route("remote", "pages/remote.tsx"),
  route("admin", "pages/admin.tsx"),
  route("plus", "pages/plus.tsx"),
  route("plus/done", "pages/plus-done.tsx"),
  route("third-party-notices", "pages/notices.tsx"),
  route("404", "pages/not-found.tsx"),
] satisfies RouteConfig;
