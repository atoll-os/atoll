#!/bin/sh
# perl-openssl.sh: lets lintian and devscripts install in debian:sid while Debian moves Perl to a new OpenSSL. Both need
# libnet-ssleay-perl, which needs the perl-openssl-abi-* it was built for. For days sid has perl-openssl-defaults for the
# new one and libnet-ssleay-perl still for the old one (2026-12-29, arm64, OpenSSL 4). Then the perl-openssl-defaults
# of testing, which fits the old one, is installed first, and apt keeps it. At any other time this does nothing.
# Run as root after `apt-get update`, before `apt-get install`.
set -eu
fits() { apt-get install -s -qq --no-install-recommends libnet-ssleay-perl > /dev/null 2>&1; }
if fits; then exit 0; fi
list=/etc/apt/sources.list.d/perl-openssl-testing.list
trap 'rm -f "$list"' EXIT
echo "deb http://deb.debian.org/debian testing main" > "$list"
apt-get update -qq
apt-get install -y -qq --no-install-recommends --allow-downgrades perl-openssl-defaults/testing
rm -f "$list"
apt-get update -qq
fits || { echo "perl-openssl.sh: libnet-ssleay-perl still does not install" >&2; exit 1; }
echo "perl-openssl.sh: perl-openssl-defaults $(dpkg-query -W -f '${Version}' perl-openssl-defaults) from testing"
