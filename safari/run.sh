# Gets every function at its fixed version, then opens them in Safari and in the iPhone and iPad simulators.
set -u
sw_vers; /usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Safari.app/Contents/Info.plist
xcrun simctl list devices available | grep -E "^--|iPhone|iPad" | head -40
mkdir -p out fns; cd fns
for n in infrastructure $(grep -o '"repository": *"[^"]*"' ../check/docs/catalog.json | sed 's/.*"bloom-\(.*\)"/\1/'); do
  [ -d bloom-$n ] || git clone -q --depth 1 -b claude/check-fixes https://github.com/Samapth-003/bloom-$n 2>/dev/null || git clone -q --depth 1 https://github.com/Samapth-003/bloom-$n || echo "no bloom-$n"
done
ls | wc -l; cd ..
node check/safari/serve.mjs fns 9000 > out/serve.log 2>&1 &
(cd fns/bloom-infrastructure && node bloom.js demo --no-open --state /tmp/demo > ../../out/demo.log 2>&1) &
sudo safaridriver --enable
for i in $(seq 40); do curl -s localhost:8300 >/dev/null && break; sleep 1; done
safaridriver -p 4444 & sleep 2
cat check/safari/plan.txt
while read device what pages; do
  [ -n "$device" ] && echo "##### $device $what" && node check/safari/check.mjs "$device" "$what" "$pages" 2>&1
done < check/safari/plan.txt
exit 0
