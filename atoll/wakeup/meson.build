project('atoll-wakeup', 'c',
  license: 'GPL-3.0-or-later',
  meson_version: '>= 0.60',
  default_options: ['c_std=gnu11', 'warning_level=2'])

add_project_arguments('-D_GNU_SOURCE', '-Wno-unused-parameter', '-Wno-missing-field-initializers', language: 'c')

gio = dependency('gio-unix-2.0', version: '>= 2.74')
hold = static_library('wakeup-hold', 'wakeup-hold.c', dependencies: gio)

executable('atoll-wakeup', 'atoll-wakeup.c', link_with: hold, dependencies: gio,
  install: true,
  install_dir: get_option('prefix') / get_option('libexecdir'))

# the hold after a wake-up against a logind of the test's own, on a D-Bus of its own (GTestDBus: dbus-daemon)
test('wakeup-hold',
  executable('test-wakeup-hold', 'tests/test-wakeup-hold.c', link_with: hold, dependencies: gio),
  timeout: 60)
