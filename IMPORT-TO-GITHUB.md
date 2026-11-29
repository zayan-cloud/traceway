# Import this into NipunS08/Traceway

This folder is the latest Traceway with the full git history (hosting fix, HTTPS sign-in fix,
light/dark switch, city-level map, Tracey dance, on-device French translation).

1. Unzip it.
2. Open a terminal in the `traceway` folder and run:

```
git remote set-url origin https://github.com/NipunS08/Traceway.git
git push -u origin main
```

(If GitHub rejects the push because your repo already has commits, use `git push -u origin main --force`.
Your repo was empty when this was made, so a normal push should work.)

Live demo right now: https://traceway-lvcw.onrender.com
To host from your own repo: render.com → New → Blueprint → pick NipunS08/Traceway (render.yaml does the rest).
