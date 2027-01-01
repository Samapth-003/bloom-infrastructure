# Gets every function at its fixed version, then opens them in Safari and in the iPhone and iPad simulators.
set -u
sw_vers; /usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Safari.app/Contents/Info.plist
D=$1; UDID=
if [ $D != mac ]; then
  UDID=$(xcrun simctl list devices available | sed -n '/iOS 26.5/,/tvOS/p' | grep -E "$([ $D = iPhone ] && echo 'iPhone 17e' || echo 'iPad mini')" | grep -oE '[0-9A-F-]{36}' | head -1)
  (xcrun simctl boot $UDID; xcrun simctl bootstatus $UDID -b > /dev/null; echo "booted $(date +%T)"; xcrun simctl openurl $UDID https://example.com) &
  BOOT=$!
fi
export UDID
mkdir -p out fns; cd fns
for n in infrastructure $(grep -o '"repository": *"[^"]*"' ../check/docs/catalog.json | sed 's/.*"bloom-\(.*\)"/\1/'); do
  [ -d bloom-$n ] || git clone -q --depth 1 -b claude/safari-fixes https://github.com/Samapth-003/bloom-$n 2>/dev/null || git clone -q --depth 1 -b claude/check-fixes https://github.com/Samapth-003/bloom-$n 2>/dev/null || git clone -q --depth 1 https://github.com/Samapth-003/bloom-$n || echo "no bloom-$n"
done
ls | wc -l; cd ..
node check/safari/serve.mjs fns 9000 > out/serve.log 2>&1 &
(cd fns/bloom-infrastructure && node bloom.js demo --no-open --state /tmp/demo > ../../out/demo.log 2>&1) &
sudo safaridriver --enable
for i in $(seq 40); do curl -s localhost:8300 >/dev/null && break; sleep 1; done
[ -n "$UDID" ] && wait $BOOT && sleep 25
safaridriver -p 4444 & sleep 2
while read device what pages; do
  [ "$device" = $D ] && echo "##### $device $what" && node check/safari/check.mjs "$device" "$what" "$pages" 2>&1
done < check/safari/plan.txt
# Small pictures in the log, for the ones that need a look
for f in $(cat check/safari/look.txt); do [ -f out/$D-$f.png ] && sips -Z 900 -s format jpeg -s formatOptions 35 out/$D-$f.png --out /tmp/x.jpg >/dev/null && echo "@@$D-$f $(base64 -i /tmp/x.jpg | tr -d '\n')"; done
exit 0
