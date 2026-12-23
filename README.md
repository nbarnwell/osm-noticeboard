# osm-noticeboard

## Setting up your development environment

1. Install `node` 24.22.3, which comes with npm 11.19.1 (recommend using `nvm`: `nvm install 24.22.3`, then `nvm use 24.22.3`)
    - Any `node` from 22.15 works, but run `npm install -g npm@11.19.1` if it comes with an npm older than 11.10. Older versions ignore the setting that refuses packages published in the last 30 days. With `nvm`, repeat this for each version of `node`
1. Create the `OSM_client_id` and `OSM_client_secret` environment variables with values obtained from Online Scout Manager
1. Optional: create the `ADMIN_USERNAME` and `ADMIN_PASSWORD` environment variables to use `/diag.html`
1. Run `npm install`

## Running the app

1. Run `npm run start`

## Running the tests

1. Run `npm test` (the tests don't call Online Scout Manager)

## What the board shows

- **Sessions on now.** Up to two can be shown side by side, so that two sections meeting at once can each see their own. A session stays up for 15 minutes after it ends, unless another is running.
- **Location.** A session with no location in OSM counts as being at the hut, and goes before any with a location. So leave the location empty for meetings at the hut.
- **Missing times.** A session without a start or end time in OSM shows all day, marked "No time set in OSM", until its times are set there.
- **Events.** The next five are listed. Each stays until it ends, and is highlighted while it is on. With two sessions showing, both sections' events are listed together.

## Session summary page

`http://pi-hostname:3000/sessions.html` shows every section's sessions week by week for one term, so you can see which weeks still need planning. A section without that term in OSM is left out.

It opens on the current term, or on the next one between terms. The links go to the previous and next terms, back as far as terms that ended up to a year ago. These are OSM's own terms, so each is about half a school term.

A session to check is marked in amber:

- **No start or finish time**, **No start time** or **No finish time**: the time is empty or 00:00 in OSM.
- **Finishes at or before its start time.**
- **Not on the usual day**: it isn't on the section's meeting day, and nothing else that week is.

A session that is on now is highlighted and marked **On now**, as of when the page was loaded.

Each session links to the board as it will look at that time, or as it looked then. While the board is showing a chosen time, a bar says so and links back to the live board, so use that before leaving it on screen. The page's **Noticeboard** link opens the live board, and the board's settings panel (top right) has a **Session summary** link back.

OSM has no holiday dates, so holidays show as **No session**, usually in a term's first and last weeks.

The page needs no login, so anyone on the network can see it. Make corrections in OSM; they can take up to 15 minutes to show.

## When Online Scout Manager is unavailable

Responses from OSM are saved in `cache/` and reused for 15 minutes. After that, if a fresh copy can't be fetched, the saved one is served however old it is, and the log warns that it's using stale data. Network errors, timeouts and server errors are retried once. If the retry fails too, the app stops trying OSM for up to 30 seconds and uses saved responses straight away, so the board isn't left blank while every request fails in turn. It also waits less time for an answer (3 seconds rather than 10) when it has a saved response to use instead. A 403 is retried once with a new token. When fewer than 5 API calls remain, the app waits for the rate limit to reset, for up to an hour. The group and section names in the header are optional: if only they can't be loaded, the board still shows the programme, without the gold bar.

When this happens, the board shows a gold bar under its header, giving the date and time its information was last correct. If it has nothing to show, the bar says when it will try again. It tries at every quarter hour, and the bar goes away once it gets fresh data. To find the cause, look in the service's log at around that time: `journalctl -u osm-noticeboard`.

Saved responses that haven't been updated for 30 days are deleted when the app starts and once a day, so they don't fill the SD card. The 30 days are counted back from the newest saved response, so nothing is deleted while OSM can't be reached.

## Working without an internet connection

The board's code, styles and font are npm packages served by the noticeboard itself, so it can start offline and show saved data. Badge images still come from OSM, and the badge's name is shown if one can't be loaded.

## The diagnostics page

`/diag.html` shows the state of the connection to OSM, and can delete the token, reset the API state and clear the cache. It can also [add background photos](#adding-background-photos). The board's settings panel (top right) has a **Diagnostics** link, and the page links back to the board.

The browser stays signed in until it is closed. After using the page on the board's own screen, reboot the Pi or run `systemctl --user restart osm-noticeboard-kiosk`, otherwise anyone at the board can open the page without the password.

It asks for a username and password, which you choose yourself. Until both are set, the page is unavailable but the board still works.

To set or change them on the Pi:

1. Open the env file: `vi ~/osm-noticeboard.env`
1. Add these two lines, or edit them if they are already there:
    ```
    ADMIN_USERNAME=choose-a-username
    ADMIN_PASSWORD=choose-a-long-password
    ```
1. Restart the service: `sudo systemctl restart osm-noticeboard`
1. Open `http://pi-hostname:3000/diag.html` and sign in

On a development machine, set them as environment variables before running `npm run start`. In PowerShell, for that window only:

```powershell
$env:ADMIN_USERNAME = 'choose-a-username'
$env:ADMIN_PASSWORD = 'choose-a-long-password'
```

The noticeboard uses plain HTTP, so someone capturing network traffic could read the password. Use a long one that isn't used anywhere else. Letters, digits and hyphens are safest, because the env file treats some other characters specially. The username can't contain a colon.

### Adding background photos

Open the diagnostics page on a phone or computer on the same network, sign in and choose the photos under **Background photos**. The new photos are used from the board's next page load, so reload the kiosk page or reboot the Pi to see them sooner.

- `BACKGROUND_IMAGES_DIR` must be set and its folder must exist (see [Configuring on a Raspberry Pi for the first time](#configuring-on-a-raspberry-pi-for-the-first-time)).
- Photos are shrunk to at most 2560 pixels and saved as JPEGs without the details stored in them, such as location. GIFs are saved unchanged, up to 10 MB.
- Anyone on the network can see the photos, so only use ones you have permission to display.
- To remove one, delete its file from the folder on the Pi. Uploaded files are named `upload-` and a code.

## When deploying

### Updating an existing installation

On the Pi, run:

```bash
~/osm-noticeboard/scripts/update.sh
```

It makes the checkout match `origin/main`, reinstalls dependencies, records the version and restarts the service. It stops without changing anything if there is no `osm-noticeboard` service (so it can't reset a development checkout by accident) or if tracked files have been edited. Local commits are discarded. If a step fails, the service is not restarted.

Installations set up before the diagnostics page needed a password must have `ADMIN_USERNAME` and `ADMIN_PASSWORD` added to `~/osm-noticeboard.env`, or that page will be unavailable (see [The diagnostics page](#the-diagnostics-page)).

The script restarts the server but not Chromium, so reload the kiosk page (or reboot the Pi) after an update.

If `node_modules` is broken, you can repair it by running `npm ci` by hand.

### Configuring on a [[Raspberry Pi]] for the first time

- Enable wifi
    - Run:
        ```bash
        sudo raspi-config
        ```
    - Go to:
        ```
        Localisation Options → WLAN Country
        ```
    - Choose your country (e.g. “GB – United Kingdom”)
    - Finish and reboot:
        ```bash
        sudo reboot
        ```
- Upgrade packages
    
    ```bash
    sudo apt update
    sudo apt full-upgrade -y
    ```
- Install base utilities (recommended before installing Node)
    
    ```bash
    sudo apt install -y git curl
    ```
    
- Install Node.js (LTS version, properly) using the official NodeSource repo for stability and performance:
    ```bash
    curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
    sudo apt install -y nodejs
    node -v
    npm -v
    ```
    On a 32-bit OS, use `setup_22.x` instead of `setup_lts.x`, because Node 24 has no official 32-bit ARM build.
- Don't install "unclutter" to hide mouse cursor as it's not supported on "Wayland" (it's designed for X11)
- Create a *passphraseless* key using [instructions on Github](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/generating-a-new-ssh-key-and-adding-it-to-the-ssh-agent#generating-a-new-ssh-key)
    ```bash
    ssh-keygen -t ed25519 -C "OSM Noticeboard" -f ~/.ssh/id_ed25519_github-osmnoticeboard
    ```
- Add to `~/.ssh/config` file:
    ```
    Host github-osmnoticeboard
    HostName github.com
    User git
    IdentityFile ~/.ssh/id_ed25519_github-osmnoticeboard
    IdentitiesOnly yes
    ```
- Add your public key to GitHub: 
    ```bash
    cat ~/.ssh/id_ed25519_github-osmnoticeboard.pub
    ```
    Copy that output and add it to your GitHub account under: Settings → SSH and GPG keys → New SSH key.
- *(Possibly not necessary since using a passwordless key)*: Tell ssh to use the key:
    ```bash
    ssh-add ~/.ssh/id_ed25519_github-osmnoticeboard
    ```
- Clone the repo to `~/osm-noticeboard`
    - `git clone git@github-osmnoticeboard:your-github-username-here/osm-noticeboard.git`
- Perform `npm ci`
- Run `npm run update-version` (this writes the current version of the app to a file so it can be displayed on the UI and should be re-run on each upgrade)
- Create an .env file for the OSM API credentials and other settings
    
    - `vi ~/osm-noticeboard.env`
    -
        ```
        OSM_client_id=your-client-id-here
        OSM_client_secret=your-client-secret-here
        ADMIN_USERNAME=choose-a-username
        ADMIN_PASSWORD=choose-a-long-password
        BACKGROUND_IMAGES_DIR=/home/admin/osm-noticeboard-data/backgrounds
        ```
    - Fix line-endings with `:s%/\r//` before saving, or `dos2unix [filename]` after saving, if necessary
    - The file holds a password, so only let its owner read it: `chmod 600 ~/osm-noticeboard.env`
- Optional: add custom background images outside the repo (survives `git pull`)
    - Create the directory:
        ```bash
        mkdir -p ~/osm-noticeboard-data/backgrounds
        ```
    - Set `BACKGROUND_IMAGES_DIR` in the env file (see above)
    - Supported formats: `.jpg`, `.jpeg`, `.png`, `.webp`, `.gif`
    - If the directory is missing or empty, the app falls back to `public/images/backgrounds/` (default: `background.jpg`)
    - On each page load the app picks one image at random from the configured directory
    - The easiest way to add images is to [upload them from the diagnostics page](#adding-background-photos) once the noticeboard is running
    - Alternative: copy them from a USB stick
        1. Copy the image files onto a USB stick on your PC
        2. Plug the stick into the Pi — it usually mounts under `/media/admin/` (check with `ls /media/admin`)
        3. Copy the files across (adjust the USB mount name to match yours):
            ```bash
            cp /media/admin/USBSTICK/*.jpg /media/admin/USBSTICK/*.png ~/osm-noticeboard-data/backgrounds/
            ```
        4. Confirm they are there:
            ```bash
            ls ~/osm-noticeboard-data/backgrounds
            ```
        5. If you just added `BACKGROUND_IMAGES_DIR` to the env file for the first time, restart the service:
            ```bash
            sudo systemctl restart osm-noticeboard
            ```
           (New images added later are picked up on the next page load without a restart.)
    - Alternative from another computer on the same network:
        ```bash
        scp *.jpg *.png admin@pi-hostname:~/osm-noticeboard-data/backgrounds/
        ```
- Check where `node` is using `which node` (for the next step)
    
- Configure `systemd` to start the webapp
    
    - Create a service file with `sudo vi /etc/systemd/system/osm-noticeboard.service`
    -
        ```
        [Unit]
        Description=OSM Noticeboard
        After=network.target
        
        [Service]
        User=admin
        WorkingDirectory=/home/admin/osm-noticeboard
        
        # Load environment variables from a file
        EnvironmentFile=/home/admin/osm-noticeboard.env
        
        # Command to start your app
        ExecStart=/usr/bin/node /home/admin/osm-noticeboard/app.js
        
        # Restart on failure
        Restart=always
        RestartSec=10
        
        # Output logs to journald
        StandardOutput=journal
        StandardError=journal
        
        [Install]
        WantedBy=multi-user.target
        ```
    - Fix line-endings with `:s%/\r//` before saving, or `dos2unix [filename]` after saving, if necessary
    - Reload systemd:
        ```bash
        sudo systemctl daemon-reload
        ```
    - Enable the service to start at boot:
    -
        ```bash
        sudo systemctl enable osm-noticeboard
        ```
    - Start it now:
    -
        ```bash
        sudo systemctl start osm-noticeboard
        ```
- Configure a systemd user service to start the browser in kiosk mode on startup:
    - Create an autostart script to open the browser:
        ```bash
        sudo vi ~/osm-noticeboard.sh
        ```
    - Script content:
        ```bash
        #!/bin/bash
        
        sleep 10
        /usr/bin/chromium --kiosk http://localhost:3000 --noerrdialogs --disable-infobars --disable-session-crashed-bubble
        ```
    - Make it executable:  
        ```bash
        sudo chmod +x ~/osm-noticeboard.sh
        ```
    - Create the service file
        
        ```bash
        mkdir -p ~/.config/systemd/user
        vi ~/.config/systemd/user/osm-noticeboard-kiosk.service
        ```
    - Service file content:
        ```
        [Unit]
        Description=OSM Noticeboard Kiosk Mode
        After=graphical-session.target
        PartOf=graphical-session.target
        
        [Service]
        Type=simple
        ExecStart=/home/admin/osm-noticeboard.sh
        Restart=on-failure
        RestartSec=20
        
        [Install]
        WantedBy=graphical-session.target
        ```
    - Enable the service:
        ```bash
        systemctl --user daemon-reload
        systemctl --user enable osm-noticeboard-kiosk
        systemctl --user start osm-noticeboard-kiosk
        ```