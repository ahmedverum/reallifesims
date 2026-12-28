"""Turns a combination of clothes into the request for one "on me" picture, and makes it. Used by server.py and tools/outfits.py.
Who the person is comes from my/person.json, what each piece looks like when worn from "look" in my/wardrobe.json. Neither ever leaves this computer, except to OpenAI when a picture is made."""
import hashlib, json, os, re, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); MY = os.path.join(ROOT, 'my'); sys.path.append(os.path.join(ROOT, 'tools'))
import picture
ME = [os.path.join(MY, 'me', f) for f in ('face.jpg', 'body-1.jpg', 'body-2.jpg')]
SAY = {'he': ('he', 'him', 'his'), 'she': ('she', 'her', 'her'), 'they': ('they', 'them', 'their')}

# Ordinary places with nothing recognisable in them. {He} etc. becomes the person's own word. Swap in places like the ones around you.
SCENES = [
 '{He} stand{s} on a quiet, ordinary footpath beside a plain pale rendered wall. Overcast daylight.',
 '{He} {is} on a plain concrete driveway beside a white weatherboard wall. Bright overcast daylight.',
 '{He} stand{s} beside a plain white-painted brick wall just after sunset. Soft, even evening light, no lamps.',
 '{He} stand{s} on a short concrete path in front of a weathered grey timber fence with a strip of grass. Overcast daylight.',
 '{He} stand{s} outside an ordinary building with a pale concrete wall and the edge of a glass door. Soft daylight.',
 '{He} {is} on a quiet side street beside a grey concrete wall with small stains and cracks. Flat overcast daylight.',
 '{He} stand{s} at the entrance of an ordinary office, pale stone wall, one concrete step. Soft morning light.',
 '{He} {is} on a residential footpath beside a low white-painted wall with a bit of hedge above it. Soft sun from the side.',
 '{He} {is} on a footpath beside a plain red-brick wall, a few dry leaves on the ground. Cool overcast daylight.',
 '{He} stand{s} in front of a closed pale grey garage door, concrete ground with a few marks. Flat daylight.',
 '{He} stand{s} on a gravel path beside a clipped green hedge. Overcast daylight.',
 '{He} {is} on a wide footpath beside a cream wall with a drain pipe. Hazy bright daylight.',
 '{He} stand{s} on a worn timber deck beside a pale grey weatherboard wall. Soft summer daylight.',
 '{He} stand{s} in an ordinary office hallway, off-white wall, short grey carpet, daylight coming from a window to one side.',
 '{He} stand{s} beside a dark charcoal painted brick wall, plain asphalt underfoot, just after sunset. Soft even evening light, no lamps.',
 '{He} {is} on a quiet footpath beside an old stone wall with a little moss. Cool overcast daylight.',
 '{He} {is} on a paved path with tall dry grass and a pale timber fence behind. Hazy afternoon daylight.',
 '{He} {is} on a footpath just after rain beside a plain grey stone wall, a few small puddles. Soft overcast daylight.',
 '{He} stand{s} in a plain covered walkway with concrete pillars. Soft daylight from one side.',
 '{He} stand{s} in an ordinary living room, white wall, linen curtain at the edge of a window, worn timber floor. Soft daylight from the window.',
]
POSES = [
 'Weight on one leg, one hand in {his} trouser pocket, the other arm loose, looking at the camera with an easy natural smile.',
 'Caught mid-step walking slowly towards the camera, arms swinging loosely, looking at the camera with a relaxed half smile.',
 'Standing relaxed with one hand in {his} pocket, head turned very slightly, calm closed-mouth smile at the camera.',
 'Both thumbs resting in {his} trouser pockets, shoulders loose, small warm smile at the camera.',
 'Standing with one foot slightly forward, holding {his} phone down by {his} side, looking at the camera, relaxed and not quite posing.',
 'Standing square but loose, both hands in {his} pockets, chin level, calm confident look at the camera, no big smile.',
 'Holding a plain takeaway coffee cup in one hand, the other hand in {his} pocket, friendly smile at the camera.',
 'Mid-laugh as if the friend taking the photo just said something funny, one hand half out of {his} pocket, eyes on the camera.',
 'One hand straightening the cuff of {his} other sleeve, looking up at the camera with a small amused smile.',
 'Pushing one sleeve a little way up {his} forearm, glancing at the camera with a relaxed smile.',
]
OVER_SHIRT = ('The jumper is worn over the shirt: the shirt collar sits neatly out at the neck with only its top button open, a sliver of shirt cuff shows at each wrist, '
              'and the jumper covers everything else, no shirt hem hanging out. If the jumper has a zip, it is open by about a hand width.')

def data():
    f = os.path.join(MY, 'wardrobe.json'); return json.load(open(f, encoding='utf8')) if os.path.exists(f) else {'items': [], 'outfits': []}
def person():
    f = os.path.join(MY, 'person.json')
    if not os.path.exists(f): raise picture.Problem('There are no photos of you yet, so I can\'t show clothes on you.')
    return json.load(open(f, encoding='utf8'))
def key(top, jacket, trousers, shoes): return '+'.join((top, jacket or '-', trousers, shoes))
def describe(it):
    colour = it.get('colour') or ''; return it.get('look') or f"{'' if colour.lower() in it['name'].lower() else colour + ' '}{it['name']}, {(it.get('fit') or 'regular').lower()} fit"
def ref(it): return os.path.join(MY, 'refs', it['id'] + '.jpg')

def prompt(top, jacket, trousers, shoes, wear='', scene=None, pose=None):
    """The four are pieces from my/wardrobe.json (jacket may be None)."""
    me = person(); he, him, his = SAY.get(me.get('say'), SAY['they']); many = he == 'they'
    words = lambda t: t.replace('{He}', he.capitalize()).replace('{he}', he).replace('{him}', him).replace('{His}', his.capitalize()).replace('{his}', his).replace('{is}', 'are' if many else 'is').replace('stand{s}', 'stand' if many else 'stands')
    layer = 'jacket' if jacket and jacket['type'] == 'jacket' else 'jumper worn over the shirt'
    pieces = [('shirt underneath' if jacket and layer != 'jacket' else 'top', top)] + ([(layer, jacket)] if jacket else []) + [('trousers', trousers), ('shoes', shoes)]
    seed = int(hashlib.sha1(key(top['id'], jacket and jacket['id'], trousers['id'], shoes['id']).encode()).hexdigest(), 16)
    scene = SCENES[(seed if scene is None else scene) % len(SCENES)]; pose = POSES[(seed // 97 if pose is None else pose) % len(POSES)]
    lines = [f'- {kind.capitalize()} (image {n}): {describe(it)}.' for n, (kind, it) in enumerate(pieces, 4)]; names = ', '.join(f'image {n} is the {kind}' for n, (kind, _) in enumerate(pieces, 4))
    if not wear and jacket: wear = 'The jacket is worn open over the top.' if layer == 'jacket' else OVER_SHIRT
    if not wear: wear = 'Worn the way a good stylist would wear these pieces together. Any shirt is buttoned up with only the top button open.'
    who = me.get('who', 'person'); shoulders = f" {{His}} shoulders are {me['shoulders']} of {{his}} height wide." if me.get('shoulders') else ''
    return words(f"""Image 1 is a close-up of a {who}'s face. Images 2 and 3 are the same {who} at full length, true photos of {{his}} build: ignore the clothes and places in them. {names[0].upper() + names[1:]}.

Make a candid full-length photo of this same {who} wearing exactly these clothes.

THE {who.upper()}. The same person, instantly recognisable to a friend: {me['face']} Keep {{his}} natural asymmetry, pores and skin texture. Do not tidy up {{his}} face.

{{HIS}} PROPORTIONS, copied from images 2 and 3. {me['cm']} cm tall and {me['kg']} kg, {me['build']}. From the top of {{his}} hair to {{his}} soles {{he}} {{is}} about {me.get('heads', 7.3)} heads tall, so {{his}} head is fairly small in the picture and must not look big for {{his}} body.{shoulders} {me.get('legs', '')} Do not slim {{him}} or bulk {{him}} up.

THE CLOTHES, exactly as in the pictures, same colours, same fit, same details:
{chr(10).join(lines)}
{wear}

THE MOMENT. A friend took this on a phone without much planning. {scene} {pose}

THE PHOTO. Phone camera held level at chest height from about five metres away, so nothing is stretched by the lens. Whole body in frame, a little off centre, with room to spare: clear space above {{his}} hair and a clear strip of ground below both shoes. Neither shoe touches the edge of the picture. Everything in focus including the background. True colours, soft shadow under {{his}} feet. A little sensor noise, real creases in the cloth, a few stray hairs, small marks on the ground and wall. No studio light, no blurred background, no filter, no glow, no smooth skin, no signs or shop names, nobody else in frame.
""").replace('{HIS}', his.upper())

def make(got, out, wear='', scene=None, pose=None):
    """got: {top, jacket, trousers, shoes} as pieces. Saves a WebP at `out` and returns what it cost in US$."""
    from PIL import Image
    pieces = [got[k] for k in ('top', 'jacket', 'trousers', 'shoes') if got.get(k)]; refs = ME + [ref(p) for p in pieces]
    if not all(map(os.path.exists, ME)): raise picture.Problem('There are no photos of you yet, so I can\'t show clothes on you.')
    if not all(map(os.path.exists, refs)): raise picture.Problem('One of these pieces has no proper picture yet, so I can\'t show it on you.')
    with tempfile.TemporaryDirectory() as d:
        png = os.path.join(d, 'o.png'); cost = picture.make(png, prompt(got['top'], got.get('jacket'), got['trousers'], got['shoes'], wear, scene, pose), refs, '1536x2048', 'xhigh'); os.makedirs(os.path.dirname(out), exist_ok=True); Image.open(png).convert('RGB').save(out, quality=88, method=6)
    return cost
