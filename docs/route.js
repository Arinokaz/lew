{
  const base = new URL("./", location.href);
  const route = /^(onboarding|learn|repeat|quiz|dictionary|stats|settings)$/;
  if (document.currentScript.hasAttribute("data-redirect")) {
    if (route.test(location.pathname.slice(base.pathname.length))) {
      base.searchParams.set("p", location.pathname + location.search + location.hash);
    }
    location.replace(base);
  } else {
    const path = new URLSearchParams(location.search).get("p");
    if (path?.startsWith(base.pathname) && route.test(path.slice(base.pathname.length).split(/[?#]/)[0])) {
      history.replaceState(null, "", path);
    }
  }
}
