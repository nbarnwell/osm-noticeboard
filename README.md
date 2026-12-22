# osm-noticeboard

## Setting up your development environment

1. Install `node` (recommend using `nvm`)
1. Create the `OSM_client_id` and `OSM_client_secret` environment variables with values obtained from Online Scout Manager
1. Run `npm install`

## Running the app

1. Run `npm run start`

## Running the tests

1. Run `npm test` (the tests don't call Online Scout Manager)

## When Online Scout Manager is unavailable

Responses from OSM are saved in `cache/` and reused for 15 minutes. After that, if a fresh copy can't be fetched, the saved one is served however old it is, and the log warns that it's using stale data. Network errors, timeouts and server errors are retried once. A 403 is retried once with a new token. When fewer than 5 API calls remain, the app waits for the rate limit to reset, for up to an hour.

If the board can't load its data when the page first opens, it tries again at the next quarter hour.

## When deploying

### Updating an existing installation

On the Pi, run:

```bash
~/osm-noticeboard/scripts/update.sh
```

It makes the checkout match `origin/main`, reinstalls dependencies, records the version and restarts the service. It stops without changing anything if there is no `osm-noticeboard` service (so it can't reset a development checkout by accident) or if tracked files have been edited. Local commits are discarded. If a step fails, the service is not restarted.

The script restarts the server but not Chromium, so reload the kiosk page (or reboot the Pi) after an update.

On a 32-bit Raspberry Pi OS, the first install, or one that changes `sqlite3` or moves to a new major Node version, can take a long time (about 13 minutes on a Raspberry Pi 3), because `sqlite3` is compiled from source with almost no output. Don't interrupt it or reboot. To check on it, run this in another terminal:

```bash
ps -C cc1,cc1plus,make,npm -o pid,etime,time,%cpu,args | cut -c1-120
```

If `TIME` is going up for `cc1` or `cc1plus`, it is still compiling. Stopping the kiosk with `systemctl --user stop osm-noticeboard-kiosk` frees memory; afterwards, start it again with `systemctl --user start osm-noticeboard-kiosk`.

If `node_modules` is broken, you can repair it by running `npm ci` by hand. This compiles `sqlite3` again.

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
    sudo apt install -y git curl build-essential pkg-config
    ```
    
- Install Node.js (LTS version, properly) using the official NodeSource repo for stability and performance:
    ```bash
    curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
    sudo apt install -y nodejs
    node -v
    npm -v
    ```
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
- Perform `npm install` (this can be slow on a 32-bit OS: see the note under [Updating an existing installation](#updating-an-existing-installation))
- Run `npm run update-version` (this writes the current version of the app to a file so it can be displayed on the UI and should be re-run on each upgrade)
- Create an .env file for the OSM API credentials
    
    - `vi ~/osm-noticeboard.env`
    -
        ```
        OSM_client_id=your-client-id-here
        OSM_client_secret=your-client-secret-here
        BACKGROUND_IMAGES_DIR=/home/admin/osm-noticeboard-data/backgrounds
        ```
    - Fix line-endings with `:s%/\r//` before saving, or `dos2unix [filename]` after saving, if necessary
    - Check permissions with `ls -l ~/osm-noticeboard.env`
- Optional: add custom background images outside the repo (survives `git pull`)
    - Create the directory:
        ```bash
        mkdir -p ~/osm-noticeboard-data/backgrounds
        ```
    - Set `BACKGROUND_IMAGES_DIR` in the env file (see above)
    - Supported formats: `.jpg`, `.jpeg`, `.png`, `.webp`, `.gif`
    - If the directory is missing or empty, the app falls back to `public/images/backgrounds/` (default: `background.jpg`)
    - On each page load the app picks one image at random from the configured directory
    - Easiest way to copy images onto the Pi: from a USB stick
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