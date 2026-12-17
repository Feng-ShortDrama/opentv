// Electron removes NODE_EXTRA_CA_CERTS before the main JS entry point.
// Read only our own launch record. Expose no PID or key selector to JS.
#include <node_api.h>
#include <stdlib.h>
#include <string.h>
#include <sys/sysctl.h>
#include <unistd.h>

static const char *launch_ca(const char *data, size_t size) {
  int argc;
  if (size <= sizeof(argc)) return NULL;
  memcpy(&argc, data, sizeof(argc));
  if (argc < 1) return NULL;
  const char *end = data + size;
  const char *p = data + sizeof(argc);
  // KERN_PROCARGS2 returns the executable, padding, argc strings, then env.
  p = memchr(p, 0, end - p);
  if (!p) return NULL;
  while (p < end && !*p) ++p;
  for (int i = 0; i < argc; ++i) {
    const char *nul = memchr(p, 0, end - p);
    if (!nul) return NULL;
    p = nul + 1;
  }
  const char key[] = "NODE_EXTRA_CA_CERTS=";
  while (p < end && *p) {
    const char *nul = memchr(p, 0, end - p);
    if (!nul) return NULL;
    if (strncmp(p, key, sizeof(key) - 1) == 0) return p + sizeof(key) - 1;
    p = nul + 1;
  }
  return NULL;
}

NAPI_MODULE_INIT() {
  (void)exports;
  napi_value value;
  napi_get_undefined(env, &value);
  int mib[] = { CTL_KERN, KERN_PROCARGS2, getpid() };
  size_t size = 0;
  if (sysctl(mib, 3, NULL, &size, NULL, 0) != 0 || !size) return value;
  char *data = malloc(size);
  if (!data) return value;
  if (sysctl(mib, 3, data, &size, NULL, 0) == 0) {
    const char *file = launch_ca(data, size);
    if (file) napi_create_string_utf8(env, file, NAPI_AUTO_LENGTH, &value);
  }
  free(data);
  return value;
}
