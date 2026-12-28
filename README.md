# Real Life Sims

Your own clothes, outfits shown on you, and your own bedroom in 3D. You take the photos. Your Claude does the rest.

![A made-up example room](docs/example-room.jpg)

*(This is the made-up example room that comes with it. Yours replaces it.)*

## Start here

> [!IMPORTANT]
> **Your Claude must be on Opus 5.6 with max effort.** This is a lot of careful looking and measuring, and smaller settings give you mush.
> In Claude Code type `/model claude-opus-5-6`, then `/effort max`. Max only lasts for one session, so type `/effort max` again every time you come back.

1. **Install [Claude Code](https://code.claude.com/docs/en/quickstart)** and set it up as above.
2. **Get ChatGPT's image maker.** That is an OpenAI API key, from [platform.openai.com/api-keys](https://platform.openai.com/api-keys), with about US$10 of credit on it. A normal ChatGPT subscription does not include this. OpenAI may ask you to prove who you are first, so do it early.
3. **Paste this to Claude:**

   ```
   Set up https://github.com/ahmedverum/reallifesims with me. Read the README and follow the "For Claude" part, one small step at a time.
   ```

Claude then tells you which photos to take and where to put them.

**The photos decide how good it gets.** Daylight, one piece of clothing per photo, the same spot and the same angle every time. For the room: every corner, then close-ups. Ten extra minutes here is worth more than anything Claude can do afterwards.

**What it costs:** about 7 US cents for each piece of clothing, 18 cents for each picture of you in an outfit and 1 cent to match an inspo picture. Thirty pieces and twenty outfits come to about US$6, or US$10 with some do-overs. The 3D room is free.

**It stays yours.** Everything about you goes in the folder `my`, on your computer. Git ignores that folder, so it never lands on GitHub. Photos only go to OpenAI, and only when a picture is made or compared.

---

# For Claude

You are doing this **with** someone who may never have written code. They take photos, you do everything else. Read this whole page, [docs/WARDROBE.md](docs/WARDROBE.md) and [docs/ENGINE.md](docs/ENGINE.md) before you say anything.

**First check yourself.** If you are not Opus 5.6 on max effort, tell them how to change it (see above) and wait.

## How to talk to them

- One step at a time: one short message, one thing to do, then wait. Never send the whole plan.
- Plain everyday words. No git, Python, JSON, API, commands or file paths beyond a folder on their desktop. Do all of that yourself, quietly.
- Make the folders for them and open them on their screen, so all they do is drop photos in.
- **Look at every photo they give you.** If one is dark, blurry, cut off or taken from the side, say which one and what to do differently, and ask for only that one again. Do not carry on with bad photos.
- Before anything that costs money: say what you want to make and what it costs, and wait for a yes.
- Show, don't explain. Put the photo and your result next to each other and ask "does this look like yours?"
- Do what they asked and stop. No extra features.

## Rules

- **This repo is public. Everything about the person stays in `my/`**, which git ignores. Never commit or push anything from `my/`, their photos, their name, address or measurements. If they want to improve the engine itself and share that, run `python3 tools/check_private.py` first and look at every line it reports.
- The key: ask them to paste it into the file you open for them, `~/.reallifesims/openai.key`. Never print it, repeat it, or put it in this folder.
- Only send the photos a picture needs. Crop other people out of photos of them. No street names, addresses or recognisable places in a request.
- Never slim, bulk up, smooth or beautify them. It has to be them.
- Never draw writing in a script you can't check letter by letter (religious texts, for example). Use a straight photo of the real thing.
- Never guess and call it real. When a photo doesn't show something, ask, or say it is a guess.

## Step 0: get ready (do this quietly)

1. Put this repo in a folder they will find again, for example `Real Life Sims` in their Documents.
2. In it: `python3 -m venv .venv`, then `.venv/bin/pip install -r requirements.txt` (Windows: `py -m venv .venv`, `.venv\Scripts\pip install -r requirements.txt`). Use that Python for everything below.
3. Make `Real Life Sims photos` on their desktop with four folders in it: `1 Clothes`, `2 Me`, `3 Room`, `4 Furniture`.
4. Run `start.command` (Mac) or `start.bat` (Windows) once. The page opens with the made-up room, so they see where this is going.

Then say something like:

> Hi! I'll build your wardrobe and your room with you, one small step at a time. What you see now is a made-up room. Yours comes next.
>
> First your clothes. I've opened a folder on your desktop called **1 Clothes**.

## Step 1: photos of their clothes

> Take a photo of each piece of clothing and put them in the folder that's open on your desktop.
>
> - One piece per photo, laid flat on your bed or the floor. Smooth it out and spread the sleeves.
> - Same spot, same angle for all of them: stand over it and hold the phone flat, straight above the middle.
> - Daylight, near a window, with the lamps off. Similar light for all of them.
> - The whole piece in the picture, with a bit of space around it.
> - Then one close-up of the collar or the fabric.
>
> Start with just **three** pieces. I'll check them before you do the rest.

Not an iPhone? Ask them to lay a white sheet of A4 paper next to each piece. You need it to work out the real proportions.

Shoes: one photo from the front and slightly above, one from the side, both shoes together on the floor.

Check the three. Then: "These are good, do the rest the same way", or what to change. When everything is in, go through it with them in a short list ("I count 9 tops, 2 jackets, 6 trousers, 3 pairs of shoes. Missing anything?") and ask what the photos can't tell you: which pieces are oversized, boxy, wide or slim, and any colour that looks wrong in the photos.

## Step 2: clean pictures of every piece

Everything here goes into `my/`. Keep half-finished files in `my/work/`.

1. **Straighten** each whole-piece photo: `tools/straighten.py`. Use `--white` on something neutral if the light was yellow.
2. **Measure** it in the straightened photo. Tops: body width (side to side below the armpits, no sleeves) divided by length (shoulder to hem). Trousers: length, knee width and hem width, each divided by the waistband. These numbers are what keeps a boxy tee boxy and wide trousers wide. The image maker drifts towards "normal" without them.
3. **True colour**: compare it with something white in the same photo and write it down as a hex colour.
4. **Write the request** from the templates [below](#the-requests), one text file per piece. Describe only what you can see: collar, seams, pockets, buttons, print, texture, how it is worn.
5. **Make one piece first**, show it next to the photo, and ask. Then say what the rest costs, and make them, at most six at a time:
   `tools/picture.py my/work/tee-sage.png my/work/tee-sage.txt --clear my/work/tee-sage-flat.jpg close-up.jpg`
6. **Check every single one** against its photo: outline, colour, collar, details. `tools/cutout.py` finishes it and prints the same measurements as in 2. More than about 6% off, wrong colour or an invented detail: say so more clearly in the request and make it again. Twice is usually enough.
7. Fill in `my/wardrobe.json` ([how](docs/WARDROBE.md)) and run `tools/build.py`. Open the page and look at the Clothes and Builder screens yourself before you show them.

## Step 3: photos of them

> Now you. Open the folder **2 Me** and put in three photos:
>
> 1. Your face, close up, in daylight, looking at the camera.
> 2. All of you from head to toe, standing normally. Ask someone to take it from about 5 big steps away, with the phone at chest height.
> 3. Another one from head to toe, a bit from the side.
>
> Wear normal clothes that show your shape. How tall are you, and roughly what do you weigh?

Crop them so nobody else is in them, and save them as `my/me/face.jpg`, `body-1.jpg` and `body-2.jpg`. In the full-length photos, measure how many heads tall they are and how wide their shoulders are compared with their height. Write `my/person.json` ([how](docs/WARDROBE.md)). These numbers are what stops the pictures from giving them a big head and a stranger's body.

## Step 4: outfits

Be their stylist. Write 12 to 20 outfits from what they own: every pair of trousers gets at least one, mix work, everyday, going out, warm and cold. Give each a one-line reason in plain words, and write in `wear` how it is worn (tucked in or not, zip open, sleeves rolled, where the hem lands). Suggest at most three things to buy, only if they would really unlock more outfits, and mark them `"own": false`.

Make **one** picture of them first (`tools/outfits.py 1`) and ask:

> Here's the first one. Does it look like you? Is anything off, like your face, your height or how wide the trousers are?

Fix `person.json` or the piece's `look` until they say yes. Then say what the rest costs, and make them. Look at each one: right face, right proportions, right clothes, both shoes in the picture, nothing written in the background.

From here on they can put together any combination in the Builder and press "What does it look like on me?". That only costs money when they press it.

## Step 5: photos of their room

> Ok, now your room. Tidy up a little and open the curtains. Daytime is best. Put these in **3 Room**:
>
> 1. Stand in each corner, use the 0.5× lens if you have it, and get as much of the room in as you can.
> 2. One from the door.
> 3. One straight at each wall.
> 4. Inside the closet, with the doors open.
> 5. Out of the window.
> 6. Close-ups, straight on: the carpet or floor, the wall, the curtains, your bedding, anything on the walls.

Look at them. Work out the plan of the room, then ask only for the numbers you really need, as a short numbered list (at most ten): how long each wall is, how high the ceiling is, how wide the window and the door are and how far from the corner, how big the bed is. No tape measure? A4 paper is 21 × 29.7 cm.

> Last ones. For each big thing in your room (bed, desk, chair, shelves) take one photo from the front, one from the side and one close-up of the material. Those go in **4 Furniture**.

## Step 6: build the room

[docs/ENGINE.md](docs/ENGINE.md) explains the plan of the room, the surfaces and the furniture kit. The order that works:

1. **The shell.** Write `my/room.js`: corners, windows, door, closet, lights. Open the page, stand where they stood (`Room.goView('eye')`, or walk there) and compare with the photo. Fix sizes until the lines match.
2. **The surfaces.** Turn the close-ups into pictures with `tools/textures/from_photo.py`: carpet or floor, wall, curtains, bedding, posters. Give the true daylight colour with `--colour`. This is where most of the realism comes from, and it is free.
3. **The furniture.** Start with the built-in pieces that are close. Then make their own things in `my/furniture.js`, one at a time, largest first, measured from the photos. Soft things need soft edges and real folds, nothing real has a perfectly sharp edge, and cables, books and a mug matter more than another chair.
4. **Compare.** For every view: their photo on the left, the 3D view on the right, from the same spot. List what is different, fix the biggest three, look again. Stop when what is left is small. Three or four rounds is normal.
5. Show them the two pictures next to each other and ask what still looks wrong. They know their room better than you do.

## Step 7: hand it over

> It's ready. Double-click **start** in the Real Life Sims folder to open it.
>
> - **Outfits**: what I'd wear, on you.
> - **Builder**: flick through your clothes and see any mix on you.
> - **Inspo**: drop in a picture you like and it finds the closest thing you own.
> - **Room**: drag the furniture around, or walk through it.
>
> Bought something new? Take a photo and tell me "add this".

Say what it cost in total (`tools/picture.py --spent`), what is a guess, and stop.

---

# The requests

These are the ones that worked, after a lot of tries. The image model is `gpt-image-2.6-sunburst`. Check OpenAI's docs once for a newer one and today's prices, and update the top of `tools/picture.py`.

Three things matter most: **measured proportions**, **real photos as references** (the straightened whole piece plus a close-up), and **saying which parts of the photo to ignore**.

### A top or a jacket

`--size 1152x1536 --quality high --clear`, references: straightened photo, close-up

```
Clean shop product photo of one garment: the exact [boxy sage green t-shirt] shown in image 1 (whole garment) and image 2 (close-up of the [collar and cloth]).

View: front, laid flat, photographed straight down from above, upright and centred, the whole garment in frame with a small even margin. [Both long sleeves lie down beside the body, angled slightly outwards, cuffs ending near hem level. / The short sleeves spread out naturally to each side, angled down.] [Buttoned up with only the top button open, collar neat.] No hanger, no person, no mannequin, no bed, no props. Fully transparent background, clean edges, no cast shadow.

THE SHAPE MATTERS MOST. Measured from the real garment: the body, side to side below the armpits and not counting the sleeves, is [0.80] times as wide as the length from the top of the shoulders to the hem. Do not make it longer or slimmer than that.

It must be the same garment, not a similar one:
- [Colour in words, about hex 8f9a86, and how even or washed it is.]
- [Collar: type, height, buttons or zip.]
- [Fit: boxy, regular or slim. Where the shoulder seams and hem sit.]
- [Every seam, pocket, cuff, print or logo you can really see, and where it is.]
- No readable text anywhere, including the neck label.
- Same width-to-length proportion as image 1, which has been straightened to a true view from above.

Image 1 was taken at home with the garment dropped on a bed. Ignore the bed, anything else in the photo, the colour of the light, blown-out highlights and the big creases from lying unevenly. Show it neatly laid out, with the soft slight unevenness real [cotton jersey] has.

It must look like a real photograph from a real camera in soft window light: visible [cotton jersey] texture, gentle natural shading, tiny imperfections. Not an illustration, not CGI, not airbrushed.
```

Dark piece in a brightened photo? Add: "The photo was brightened to show the details, so the real cloth is darker than it looks there."
A print or lettering that has to stay: leave out the "no readable text" line and write down exactly what it says, where it sits, how big it is and its colour.

### Trousers, jeans, shorts

Same settings.

```
Clean shop product photo of one garment: the exact [washed black jeans] shown in image 1 (whole garment, already corrected to a true straight-down view) and image 2 (close-up of the [waistband and cloth]).

View: front, laid flat, photographed straight down from above, upright and centred, the whole garment from waistband to both hems in frame with a small even margin. Fastened at the waist. Legs hang down naturally with a narrow gap between them. No person, no mannequin, no hanger, no carpet, no props. Fully transparent background, clean edges, no cast shadow.

THE SHAPE IS THE MOST IMPORTANT THING. Copy the outline of image 1. Measured from the real garment:
- total length = [2.50] times the width of the waistband
- each leg at the knee = [0.60] of the waistband width
- each hem = [0.55] of the waistband width
[Straight, roomy leg. It does not taper and it is not skinny.]

The rest must match too:
- [Colour in words, about hex 3a3a3c, fading and where it is.]
- [Pleats, pressed crease, stitching colour, pockets, button.]
- No readable text anywhere.

Ignore the colour of the light, the carpet and creases from lying unevenly. Lay it out neatly, keeping the slight natural unevenness real cloth has.

It must look like a real photograph from a real camera in soft window light: visible [denim], gentle natural folds and shading. Not an illustration, not CGI, not airbrushed.
```

### Shoes

`--size 1344x1152 --quality high --clear`, references: photo from the front and above, photo from the side. For something they might buy, use the first picture of their own shoes as the only reference and write "Image 1 only shows the photo style to copy: the camera angle, the size in the frame, the soft light and the clean cut-out. Do not copy the shoes in it."

```
Clean shop product photo of one pair of shoes: the exact [white leather runners with a green heel tab] shown in image 1 and image 2.

View: the pair standing side by side on their soles, seen from the front at a three-quarter angle and slightly from above, both shoes fully visible, centred with a small even margin. No person, no socks, no box, no props. Fully transparent background, clean edges, no cast shadow.

The shoes:
- [Colour and material of every part, about hex f1efe9.]
- [Toe shape, laces or zip, stitching, sole thickness and colour.]
- [Creases, scuffs and wear you can see.]

Left and right shoe match. It must look like a real photograph from a real camera in soft window light: real material grain, small natural creases, gentle shading. Not an illustration, not CGI, not airbrushed.
```

### Them in an outfit

You don't write this one: `helper/look.py` puts it together from `my/person.json`, the `look` of each piece and an ordinary place and pose. Read one with `tools/outfits.py --show 1`. `--size 1536x2048 --quality xhigh`, references: face, two full-length photos, then each piece on white.

What makes it look like a real photo and not like AI is already in there, so keep it when you change anything: a friend with a phone, about five metres away, at chest height; plain everyday places; no blurred background, no studio light, no smooth skin; a little noise, real creases, stray hairs; and their real proportions in numbers.
