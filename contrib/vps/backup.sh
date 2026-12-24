#!/bin/sh
# Nightly backup of Fitrix's data folder (accounts, passkeys, every user's workouts, uploads).
# Install: crontab -e  ->  15 3 * * * /opt/fitrix/contrib/vps/backup.sh
#
# The archive is ENCRYPTED with age, using only the PUBLIC key in /etc/fitrix/backup-recipient.txt.
# So this server can lock a backup but can never open one. The private key lives with the owner
# (password manager + a USB stick), never on the server. Without that file the script falls back to a
# plain archive and says so, so a missing file never stops backups.
#
# Keeps 30 days. If a user called "backuppull" exists, it can read the folder (and nothing else):
# the owner's PC uses that user to fetch the newest archive each day.
#
# A file that changes while it is being read is normal on a live server (tar says so with exit code
# 1) and does not stop the backup. Anything worse does, loudly, and leaves nothing behind: the plain
# archive exists only until it is encrypted, and is removed however this script ends.
set -eu
APP=${FITRIX_APP:-/opt/fitrix}
OUT=${FITRIX_BACKUPS:-/var/backups/fitrix}
RECIPIENT=${FITRIX_RECIPIENT:-/etc/fitrix/backup-recipient.txt}
KEEP_DAYS=30
umask 077
mkdir -p "$OUT"
stamp=$(date +%Y%m%d)
tmp="$OUT/.fitrix-data-$stamp.tmp"
part="$OUT/fitrix-data-$stamp.tgz.age.part"
trap 'rm -f "$tmp" "$part"' EXIT
trap 'exit 1' HUP INT TERM
fail() { echo "backup.sh: NO BACKUP TODAY: $1" >&2; exit 1; }
# What a run that was cut off left behind, unencrypted.
rm -f "$OUT"/.fitrix-data-*.tmp "$OUT"/fitrix-data-*.part

rc=0
tar czf "$tmp" --exclude='*.tmp' -C "$APP" data || rc=$?
[ "$rc" -le 1 ] || fail "tar stopped with code $rc"
# The archive is read back before it counts: whole, and with the accounts file in it.
tar tzf "$tmp" > /dev/null 2>&1 || fail "the archive cannot be read back"
tar tzf "$tmp" data/db.json > /dev/null 2>&1 || fail "data/db.json is not in the archive"
if [ -s "$RECIPIENT" ] && command -v age > /dev/null 2>&1; then
  age -R "$RECIPIENT" -o "$part" "$tmp" || fail "age could not encrypt it"
  mv "$part" "$OUT/fitrix-data-$stamp.tgz.age"
else
  echo "backup.sh: WARNING no encryption (need the age program and $RECIPIENT). Wrote a plain archive." >&2
  mv "$tmp" "$OUT/fitrix-data-$stamp.tgz"
fi
find "$OUT" -maxdepth 1 -name 'fitrix-data-*' -mtime +"$KEEP_DAYS" -delete
if getent group backuppull > /dev/null 2>&1; then
  chgrp backuppull "$OUT" "$OUT"/fitrix-data-* 2> /dev/null || true
  chmod 750 "$OUT"
  chmod 640 "$OUT"/fitrix-data-* 2> /dev/null || true
fi
