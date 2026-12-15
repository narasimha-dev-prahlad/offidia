// ---- Emoji dictionary and icon picker ---------------------------------------------------
// [emoji, 'Korean keywords English keywords', category]. Categories: people nature food activity travel objects symbols flags
const EMOJI_DATA = [
  ['😀', 'Wide grin laugh joy grin happy smile', 'people'], ['😃', 'Laugh joy smile happy', 'people'], ['😄', 'Laugh happiness smile laugh', 'people'], ['😁', 'Grinning laugh beam grin', 'people'],
  ['😆', 'Giggling laugh laugh haha', 'people'], ['😅', 'Nervous sweat laugh sweat smile', 'people'], ['🤣', 'Bursting funny rofl lol', 'people'], ['😂', 'Bittersweet tears laugh joy tears', 'people'],
  ['🙂', 'Slight smile slight smile', 'people'], ['🙃', 'Upside down upside down', 'people'], ['😉', 'Wink wink', 'people'], ['😊', 'Smug smile blush smile', 'people'],
  ['😇', 'Angel angel halo', 'people'], ['🥰', 'Love heart face love hearts', 'people'], ['😍', 'Heart eyes smitten heart eyes love', 'people'], ['🤩', 'Star eyes amazed star struck', 'people'],
  ['😘', 'Kiss kiss kiss', 'people'], ['😋', 'Yummy yum yum yum delicious', 'people'], ['😛', 'Tongue sticking out tongue tongue', 'people'], ['😜', 'Playful wink tongue wink tongue', 'people'],
  ['🤪', 'Silly crazy zany crazy', 'people'], ['🤑', 'Money rich money', 'people'], ['🤗', 'Hug embrace hug', 'people'], ['🤭', 'Hand over mouth laugh giggle oops', 'people'],
  ['🤫', 'Shh quiet secret shh quiet secret', 'people'], ['🤔', 'Thinking hmm thinking hmm', 'people'], ['🤐', 'Zipper mouth secret zipper mouth', 'people'], ['🤨', 'Suspicious raised eyebrow raised eyebrow', 'people'],
  ['😐', 'Expressionless neutral', 'people'], ['😑', 'Deadpan expressionless expressionless', 'people'], ['😶', 'Speechless no mouth no mouth silent', 'people'], ['😏', 'Smug grin smirk', 'people'],
  ['😒', 'Unimpressed annoyed unamused', 'people'], ['🙄', 'Eye roll exasperated eye roll', 'people'], ['😬', 'Gritting teeth awkward grimace', 'people'], ['😌', 'Relief calm relieved calm', 'people'],
  ['😔', 'Gloomy depressed pensive sad', 'people'], ['😪', 'Sleepy sleepy', 'people'], ['😴', 'Sleep snoring zzz sleep zzz', 'people'], ['😷', 'Face with mask pain mask sick', 'people'],
  ['🤒', 'Fever thermometer pain fever sick', 'people'], ['🤕', 'Injury bandage hurt bandage', 'people'], ['🤢', 'Nausea queasy nauseated', 'people'], ['🤮', 'Vomiting vomit', 'people'],
  ['🤧', 'Sneezing cold sneeze cold', 'people'], ['🥵', 'Hot heat hot', 'people'], ['🥶', 'Cold chilly cold freezing', 'people'], ['🥴', 'Dizzy intoxicated woozy', 'people'],
  ['😵', 'Dizziness fainting dizzy', 'people'], ['🤯', 'Shock head explosion mind blown', 'people'], ['🤠', 'Cowboy cowboy', 'people'], ['🥳', 'Party celebration party celebrate', 'people'],
  ['😎', 'Sunglasses cool cool sunglasses', 'people'], ['🤓', 'Glasses study nerd nerd', 'people'], ['🧐', 'Monocle observation monocle', 'people'], ['😕', 'Confused puzzled confused', 'people'],
  ['😟', 'Worried worried', 'people'], ['🙁', 'Frowning grimace frown', 'people'], ['😮', 'Surprised open mouth surprised wow', 'people'], ['😯', 'Startled hushed', 'people'],
  ['😲', 'Shocked astonished astonished', 'people'], ['😳', 'Embarrassed flustered flushed', 'people'], ['🥺', 'Pleading earnest pleading', 'people'], ['😦', 'Grimace surprise frowning', 'people'],
  ['😨', 'Fear fright fearful scared', 'people'], ['😰', 'Anxiety cold sweat anxious', 'people'], ['😥', 'Regret disappointment sad relieved', 'people'], ['😢', 'Tear sad cry sad', 'people'],
  ['😭', 'Crying loudly wailing sob cry', 'people'], ['😱', 'Screaming terror scream', 'people'], ['😖', 'Agony suffering confounded', 'people'], ['😣', 'Groaning enduring persevere', 'people'],
  ['😞', 'Disappointed disappointed', 'people'], ['😓', 'Cold sweat struggling sweat', 'people'], ['😩', 'Exhausted tired weary tired', 'people'], ['😫', 'Tired exhausted tired', 'people'],
  ['🥱', 'Yawning bored yawn bored', 'people'], ['😤', 'Snorting steam angry huff triumph', 'people'], ['😡', 'Angry rage angry rage', 'people'], ['😠', 'Angry annoyed angry', 'people'],
  ['🤬', 'Swearing anger cursing', 'people'], ['😈', 'Devil smiling devil', 'people'], ['👿', 'Angry devil imp', 'people'], ['💀', 'Skull death skull dead', 'people'],
  ['💩', 'poop', 'people'], ['🤡', 'Clown pierrot clown', 'people'], ['👻', 'Ghost spirit ghost', 'people'], ['👽', 'Alien alien', 'people'],
  ['👾', 'Game monster alien monster game', 'people'], ['🤖', 'Robot robot bot', 'people'], ['😺', 'Cat smiling cat smile', 'people'], ['😻', 'Cat heart cat love', 'people'],
  ['🙈', 'Monkey covering eyes not looking see no evil', 'people'], ['🙉', 'Monkey covering ears not listening hear no evil', 'people'], ['🙊', 'Monkey covering mouth not speaking speak no evil', 'people'],
  ['👋', 'Waving hand Hello greeting wave hello bye', 'people'], ['🤚', 'Back of hand raised back hand', 'people'], ['✋', 'Palm stop hand stop high five', 'people'], ['🖖', 'Spock vulcan', 'people'],
  ['👌', 'OK good ok', 'people'], ['🤏', 'Pinching a little pinch small', 'people'], ['✌️', 'V victory peace victory peace', 'people'], ['🤞', 'Lucky crossed fingers fingers crossed luck', 'people'],
  ['🤟', 'I love you hand love you', 'people'], ['🤘', 'rock', 'people'], ['🤙', 'Call me shaka call me', 'people'], ['👈', 'Pointing left point left', 'people'],
  ['👉', 'Pointing right point right', 'people'], ['👆', 'Pointing up point up', 'people'], ['👇', 'Pointing down point down', 'people'], ['☝️', 'Index finger one up index up', 'people'],
  ['👍', 'Like thumbs up best thumbs up like good', 'people'], ['👎', 'Dislike thumbs down thumbs down dislike bad', 'people'], ['✊', 'Fist cheering fist', 'people'], ['👊', 'Fist punch punch', 'people'],
  ['👏', 'Clapping clap applause', 'people'], ['🙌', 'Hurray both hands hooray raised hands', 'people'], ['👐', 'Both hands open open hands', 'people'], ['🤲', 'Both hands together palms up', 'people'],
  ['🤝', 'Handshake cooperation contract handshake deal', 'people'], ['🙏', 'Prayer request thanks pray please thanks', 'people'], ['✍️', 'Writing notes signature writing', 'people'], ['💅', 'Manicure nail nail polish', 'people'],
  ['💪', 'Muscle strength bicep exercise muscle strong', 'people'], ['🦵', 'Leg leg', 'people'], ['🦶', 'foot', 'people'], ['👂', 'Ear listening ear', 'people'],
  ['👃', 'nose', 'people'], ['🧠', 'Brain thinking brain', 'people'], ['🦷', 'Tooth dentist tooth', 'people'], ['👀', 'Eyes looking attention eyes look', 'people'],
  ['👁️', 'eye', 'people'], ['👅', 'tongue', 'people'], ['👄', 'Mouth lips mouth lips', 'people'], ['👶', 'Baby baby', 'people'],
  ['🧒', 'Child kid child', 'people'], ['👦', 'Boy boy', 'people'], ['👧', 'Girl girl', 'people'], ['🧑', 'Person adult person', 'people'],
  ['👨', 'Man man', 'people'], ['👩', 'Woman woman', 'people'], ['🧓', 'Elderly person older person', 'people'], ['👴', 'Grandfather old man', 'people'],
  ['👵', 'Grandmother old woman', 'people'], ['👮', 'Police officer police', 'people'], ['🕵️', 'Detective investigation detective', 'people'], ['💂', 'Royal guard guard', 'people'],
  ['👷', 'Construction worker work construction worker', 'people'], ['🤴', 'Prince prince', 'people'], ['👸', 'Princess princess', 'people'], ['🧙', 'Wizard mage wizard', 'people'],
  ['🧚', 'Fairy fairy', 'people'], ['🧛', 'Vampire vampire', 'people'], ['🧜', 'Mermaid merperson', 'people'], ['🧟', 'Zombie zombie', 'people'],
  ['🎅', 'Santa Christmas santa', 'people'], ['🦸', 'Superhero hero superhero', 'people'], ['🙋', 'Raising hand me question raising hand', 'people'], ['🙇', 'Bowing apology sorry bow sorry', 'people'],
  ['🤦', 'Hand on forehead sigh facepalm', 'people'], ['🤷', 'Do not know shrugging shoulders shrug', 'people'], ['💁', 'Guide information desk', 'people'], ['🙅', 'No forbidden X no', 'people'],
  ['🙆', 'OK circle ok gesture', 'people'], ['🧑‍💻', 'Developer programmer computer technologist developer', 'people'], ['🧑‍🎓', 'Student graduation student', 'people'], ['🧑‍🏫', 'Teacher educator teacher', 'people'],
  ['🧑‍⚕️', 'Doctor nurse medical health worker doctor', 'people'], ['🧑‍🍳', 'Cook chef cook chef', 'people'], ['🧑‍🔬', 'Scientist researcher scientist', 'people'], ['🧑‍🎨', 'Painter artist artist', 'people'],
  ['🧑‍🚀', 'Astronaut astronaut', 'people'], ['🧑‍🌾', 'Farmer farmer', 'people'], ['🧑‍🔧', 'Mechanic repair mechanic', 'people'], ['🧑‍💼', 'Office worker employee office worker', 'people'],
  ['💃', 'Woman dancing dancer', 'people'], ['🕺', 'Man dancing dancing', 'people'], ['🚶', 'Walking stroll walking', 'people'], ['🏃', 'Running jogging running', 'people'],
  ['🧘', 'Meditation yoga meditation yoga', 'people'], ['👫', 'Couple man and woman couple', 'people'], ['👪', 'Family family', 'people'], ['👥', 'People team group people team group', 'people'],
  ['👤', 'Person profile user person profile user', 'people'], ['🗣️', 'Speaking presentation speaking', 'people'], ['👣', 'Footprints footprints', 'people'],
  ['👓', 'Glasses glasses', 'people'], ['🕶️', 'Sunglasses sunglasses', 'people'], ['👔', 'Tie shirt suit necktie shirt', 'people'], ['👕', 'T-shirt clothes tshirt', 'people'],
  ['👖', 'Jeans pants jeans', 'people'], ['🧣', 'Scarf scarf', 'people'], ['🧤', 'Gloves gloves', 'people'], ['🧥', 'Coat coat', 'people'],
  ['🧦', 'Socks socks', 'people'], ['👗', 'One-piece dress dress', 'people'], ['👘', 'Kimono kimono', 'people'], ['👙', 'Bikini swimsuit bikini', 'people'],
  ['👜', 'Handbag bag handbag', 'people'], ['🎒', 'School bag backpack backpack', 'people'], ['👞', 'Dress shoes shoe', 'people'], ['👟', 'Sneakers sneaker', 'people'],
  ['👠', 'High heels high heel', 'people'], ['👑', 'Crown crown', 'people'], ['🎩', 'Hat gentleman top hat', 'people'], ['🧢', 'Cap hat cap', 'people'],
  ['🎓', 'Graduation cap graduation', 'people'], ['⛑️', 'Safety helmet helmet', 'people'], ['💄', 'Lipstick makeup lipstick', 'people'], ['💍', 'Ring marriage ring', 'people'],
  ['💎', 'Jewel diamond gem diamond', 'people'], ['☂️', 'Umbrella umbrella', 'people'],

  ['🐶', 'Puppy dog dog puppy', 'nature'], ['🐱', 'Cat cat', 'nature'], ['🐭', 'mouse', 'nature'], ['🐹', 'Hamster hamster', 'nature'],
  ['🐰', 'Rabbit rabbit bunny', 'nature'], ['🦊', 'Fox fox', 'nature'], ['🐻', 'bear', 'nature'], ['🐼', 'Panda panda', 'nature'],
  ['🐨', 'Koala koala', 'nature'], ['🐯', 'Tiger tiger', 'nature'], ['🦁', 'Lion lion', 'nature'], ['🐮', 'cow', 'nature'],
  ['🐷', 'Pig pig', 'nature'], ['🐸', 'Frog frog', 'nature'], ['🐵', 'Monkey monkey', 'nature'], ['🐔', 'chicken', 'nature'],
  ['🐧', 'Penguin penguin', 'nature'], ['🐦', 'bird', 'nature'], ['🐤', 'Chick chick', 'nature'], ['🦆', 'Duck duck', 'nature'],
  ['🦅', 'Eagle eagle', 'nature'], ['🦉', 'Owl owl', 'nature'], ['🦇', 'Bat bat', 'nature'], ['🐺', 'wolf wolf', 'nature'],
  ['🐗', 'wild boar boar', 'nature'], ['🐴', 'horse', 'nature'], ['🦄', 'unicorn unicorn', 'nature'], ['🐝', 'bee honeybee bee', 'nature'],
  ['🐛', 'caterpillar bug bug', 'nature'], ['🦋', 'butterfly butterfly', 'nature'], ['🐌', 'snail snail', 'nature'], ['🐞', 'ladybug ladybug', 'nature'],
  ['🐜', 'ant ant', 'nature'], ['🕷️', 'spider spider', 'nature'], ['🦂', 'scorpion scorpion', 'nature'], ['🦟', 'mosquito mosquito', 'nature'],
  ['🐢', 'turtle turtle', 'nature'], ['🐍', 'snake', 'nature'], ['🦎', 'lizard lizard', 'nature'], ['🦖', 'dinosaur tyrannosaurus dinosaur trex', 'nature'],
  ['🦕', 'dinosaur dinosaur sauropod', 'nature'], ['🐙', 'octopus octopus', 'nature'], ['🦑', 'squid squid', 'nature'], ['🦐', 'shrimp shrimp', 'nature'],
  ['🦀', 'crab', 'nature'], ['🐡', 'pufferfish blowfish', 'nature'], ['🐠', 'tropical fish tropical fish', 'nature'], ['🐟', 'fish fish', 'nature'],
  ['🐬', 'dolphin dolphin', 'nature'], ['🐳', 'Whale whale', 'nature'], ['🦈', 'shark shark', 'nature'], ['🐊', 'crocodile crocodile', 'nature'],
  ['🐅', 'Tiger tiger', 'nature'], ['🐆', 'leopard leopard', 'nature'], ['🦓', 'zebra zebra', 'nature'], ['🦍', 'gorilla gorilla', 'nature'],
  ['🐘', 'elephant elephant', 'nature'], ['🦛', 'hippopotamus hippo', 'nature'], ['🦏', 'rhinoceros rhino', 'nature'], ['🐪', 'camel camel', 'nature'],
  ['🦒', 'giraffe giraffe', 'nature'], ['🦘', 'kangaroo kangaroo', 'nature'], ['🐂', 'bull ox', 'nature'], ['🐎', 'racehorse horse racing', 'nature'],
  ['🐖', 'Pig pig', 'nature'], ['🐑', 'sheep', 'nature'], ['🐐', 'goat goat', 'nature'], ['🦌', 'deer deer', 'nature'],
  ['🐕', 'dog', 'nature'], ['🐩', 'poodle poodle', 'nature'], ['🐈', 'Cat cat', 'nature'], ['🐓', 'rooster rooster', 'nature'],
  ['🦃', 'turkey turkey', 'nature'], ['🦚', 'peacock peacock', 'nature'], ['🦜', 'parrot parrot', 'nature'], ['🦢', 'swan swan', 'nature'],
  ['🕊️', 'dove peace dove peace', 'nature'], ['🐇', 'Rabbit rabbit', 'nature'], ['🦝', 'raccoon raccoon', 'nature'], ['🦔', 'hedgehog hedgehog', 'nature'],
  ['🐿️', 'chipmunk squirrel chipmunk', 'nature'], ['🐾', 'paw prints animal paw prints', 'nature'], ['🐉', 'dragon', 'nature'], ['🌵', 'cactus cactus', 'nature'],
  ['🎄', 'Christmas tree christmas tree', 'nature'], ['🌲', 'tree evergreen pine evergreen tree', 'nature'], ['🌳', 'tree tree', 'nature'], ['🌴', 'palm tree palm tree', 'nature'],
  ['🌱', 'sprout shoot seedling sprout', 'nature'], ['🌿', 'herb grass leaf herb', 'nature'], ['☘️', 'clover shamrock', 'nature'], ['🍀', 'four-leaf clover luck four leaf clover luck', 'nature'],
  ['🎍', 'bamboo bamboo', 'nature'], ['🍃', 'leaf wind leaves', 'nature'], ['🍂', 'fallen leaves autumn fallen leaf autumn', 'nature'], ['🍁', 'autumn leaves fall maple leaf', 'nature'],
  ['🍄', 'mushroom mushroom', 'nature'], ['🌾', 'rice grain rice plant', 'nature'], ['💐', 'bouquet bouquet', 'nature'], ['🌷', 'tulip tulip', 'nature'],
  ['🌹', 'rose rose', 'nature'], ['🥀', 'wilted flower wilted', 'nature'], ['🌺', 'hibiscus flower hibiscus', 'nature'], ['🌸', 'cherry blossom spring cherry blossom spring', 'nature'],
  ['🌼', 'blossom', 'nature'], ['🌻', 'sunflower sunflower', 'nature'], ['🌞', 'sun face sun face', 'nature'], ['🌝', 'full moon face full moon face', 'nature'],
  ['🌚', 'crescent moon face new moon face', 'nature'], ['🌕', 'full moon full moon', 'nature'], ['🌙', 'crescent moon night crescent moon night', 'nature'], ['🌎', 'Earth Americas earth world globe', 'nature'],
  ['🌍', 'Earth Europe Africa earth world globe', 'nature'], ['🌏', 'Earth Asia earth world globe asia', 'nature'], ['🪐', 'planet Saturn planet saturn', 'nature'], ['💫', 'dizzy star dizzy star', 'nature'],
  ['⭐', 'star favorite star favorite', 'nature'], ['🌟', 'twinkling star glowing star', 'nature'], ['✨', 'sparkles new sparkles new', 'nature'], ['⚡', 'lightning electricity fast lightning zap fast', 'nature'],
  ['☄️', 'comet comet', 'nature'], ['💥', 'explosion collision boom collision', 'nature'], ['🔥', 'fire popular fire hot', 'nature'], ['🌪️', 'tornado whirlwind tornado', 'nature'],
  ['🌈', 'rainbow rainbow', 'nature'], ['☀️', 'clear sun sun sunny', 'nature'], ['🌤️', 'partly cloudy partly sunny', 'nature'], ['⛅', 'cloud sun partly cloudy', 'nature'],
  ['☁️', 'cloudy overcast cloud', 'nature'], ['🌧️', 'rain', 'nature'], ['⛈️', 'thunder lightning rain thunderstorm', 'nature'], ['🌩️', 'lightning cloud lightning', 'nature'],
  ['❄️', 'snow snowflake winter snowflake winter', 'nature'], ['☃️', 'snowman snow snowman snow', 'nature'], ['⛄', 'snowman snowman', 'nature'], ['🌬️', 'wind wind', 'nature'],
  ['💨', 'wind whoosh fast dash wind', 'nature'], ['💧', 'water droplet droplet water', 'nature'], ['💦', 'sweat water sweat splash', 'nature'], ['☔', 'umbrella rain umbrella rain', 'nature'],
  ['🌊', 'ocean wave wave ocean sea', 'nature'], ['🌫️', 'fog fog', 'nature'],

  ['🍏', 'green apple green apple', 'food'], ['🍎', 'apple apple', 'food'], ['🍐', 'pear', 'food'], ['🍊', 'tangerine orange tangerine orange', 'food'],
  ['🍋', 'lemon lemon', 'food'], ['🍌', 'banana banana', 'food'], ['🍉', 'watermelon watermelon', 'food'], ['🍇', 'grapes grapes', 'food'],
  ['🍓', 'strawberry strawberry', 'food'], ['🍈', 'melon melon', 'food'], ['🍒', 'cherry cherries', 'food'], ['🍑', 'peach peach', 'food'],
  ['🥭', 'mango mango', 'food'], ['🍍', 'pineapple pineapple', 'food'], ['🥥', 'coconut coconut', 'food'], ['🥝', 'kiwi kiwi', 'food'],
  ['🍅', 'tomato tomato', 'food'], ['🍆', 'eggplant eggplant', 'food'], ['🥑', 'avocado avocado', 'food'], ['🥦', 'broccoli broccoli', 'food'],
  ['🥬', 'cabbage vegetable leafy green', 'food'], ['🥒', 'cucumber cucumber', 'food'], ['🌶️', 'spicy chili pepper pepper spicy', 'food'], ['🌽', 'corn corn', 'food'],
  ['🥕', 'carrot carrot', 'food'], ['🧄', 'garlic garlic', 'food'], ['🧅', 'onion onion', 'food'], ['🥔', 'potato potato', 'food'],
  ['🍠', 'sweet potato sweet potato', 'food'], ['🥐', 'croissant croissant', 'food'], ['🥯', 'bagel bagel', 'food'], ['🍞', 'sliced bread bread', 'food'],
  ['🥖', 'baguette baguette', 'food'], ['🥨', 'pretzel pretzel', 'food'], ['🧀', 'cheese cheese', 'food'], ['🥚', 'egg egg', 'food'],
  ['🍳', 'fried egg cooking cooking fried egg', 'food'], ['🧈', 'butter butter', 'food'], ['🥞', 'pancake pancakes', 'food'], ['🧇', 'waffle waffle', 'food'],
  ['🥓', 'bacon bacon', 'food'], ['🥩', 'meat steak meat steak', 'food'], ['🍗', 'chicken leg chicken leg', 'food'], ['🍖', 'meat on bone meat bone', 'food'],
  ['🌭', 'hot dog hot dog', 'food'], ['🍔', 'hamburger hamburger burger', 'food'], ['🍟', 'french fries fries', 'food'], ['🍕', 'pizza pizza', 'food'],
  ['🥪', 'sandwich sandwich', 'food'], ['🥙', 'kebab stuffed flatbread', 'food'], ['🌮', 'taco taco', 'food'], ['🌯', 'burrito burrito', 'food'],
  ['🥗', 'salad salad', 'food'], ['🥘', 'stew hot pot dish stew pan', 'food'], ['🍝', 'spaghetti pasta spaghetti pasta', 'food'], ['🍜', 'ramen noodles ramen noodle', 'food'],
  ['🍲', 'stew soup pot of food stew', 'food'], ['🍛', 'curry curry', 'food'], ['🍣', 'sushi sushi', 'food'], ['🍱', 'lunch box bento', 'food'],
  ['🥟', 'dumpling dumpling', 'food'], ['🍤', 'fried shrimp fried shrimp', 'food'], ['🍙', 'rice ball triangle gimbap rice ball', 'food'], ['🍚', 'cooked rice rice', 'food'],
  ['🍘', 'rice cracker rice cracker', 'food'], ['🍥', 'fish cake fish cake', 'food'], ['🥮', 'mooncake moon cake', 'food'], ['🍢', 'skewered fish cake oden', 'food'],
  ['🍡', 'dango dango', 'food'], ['🍧', 'shaved ice shaved ice', 'food'], ['🍨', 'ice cream ice cream', 'food'], ['🍦', 'soft-serve ice cream soft ice cream', 'food'],
  ['🥧', 'pie pie', 'food'], ['🧁', 'cupcake cupcake', 'food'], ['🍰', 'cake slice cake', 'food'], ['🎂', 'Birthday cake birthday cake', 'food'],
  ['🍮', 'Pudding pudding custard', 'food'], ['🍭', 'Lollipop lollipop', 'food'], ['🍬', 'Candy candy', 'food'], ['🍫', 'Chocolate chocolate', 'food'],
  ['🍿', 'Popcorn popcorn', 'food'], ['🍩', 'Donut doughnut', 'food'], ['🍪', 'Cookie cookie', 'food'], ['🌰', 'chestnut', 'food'],
  ['🥜', 'Peanut peanuts', 'food'], ['🍯', 'honey', 'food'], ['🥛', 'Milk milk', 'food'], ['🍼', 'Baby bottle baby bottle', 'food'],
  ['☕', 'Coffee tea coffee', 'food'], ['🍵', 'Green tea tea', 'food'], ['🧃', 'Juice box juice box', 'food'], ['🥤', 'Drink cup soda soda cup', 'food'],
  ['🧋', 'Bubble tea bubble tea', 'food'], ['🍶', 'Sake alcohol sake', 'food'], ['🍺', 'Beer beer', 'food'], ['🍻', 'Cheers beer cheers beers', 'food'],
  ['🥂', 'Cheers champagne clink toast', 'food'], ['🍷', 'Wine wine', 'food'], ['🥃', 'Whiskey whisky', 'food'], ['🍸', 'Cocktail cocktail', 'food'],
  ['🍹', 'Tropical drink tropical drink', 'food'], ['🍾', 'Champagne celebration champagne', 'food'], ['🧊', 'Ice ice', 'food'], ['🥄', 'Spoon spoon', 'food'],
  ['🍴', 'Fork knife meal fork knife', 'food'], ['🍽️', 'Meal plate restaurant plate dinner', 'food'], ['🥢', 'Chopsticks chopsticks', 'food'], ['🧂', 'Salt salt', 'food'],

  ['⚽', 'Soccer soccer football', 'activity'], ['🏀', 'Basketball basketball', 'activity'], ['🏈', 'American football american football', 'activity'], ['⚾', 'Baseball baseball', 'activity'],
  ['🥎', 'Softball softball', 'activity'], ['🎾', 'Tennis tennis', 'activity'], ['🏐', 'Volleyball volleyball', 'activity'], ['🏉', 'Rugby rugby', 'activity'],
  ['🎱', 'Billiards billiards', 'activity'], ['🏓', 'Table tennis ping pong', 'activity'], ['🏸', 'Badminton badminton', 'activity'], ['🏒', 'Hockey hockey', 'activity'],
  ['⛳', 'Golf golf', 'activity'], ['🏹', 'Bow archery archery bow', 'activity'], ['🎣', 'Fishing fishing', 'activity'], ['🥊', 'Boxing boxing', 'activity'],
  ['🥋', 'Dobok taekwondo judo martial arts', 'activity'], ['⛸️', 'Skate ice skate', 'activity'], ['🎿', 'Ski ski', 'activity'], ['🏂', 'Snowboard snowboard', 'activity'],
  ['🏋️', 'Weightlifting gym exercise weight lifting gym', 'activity'], ['🤸', 'Gymnastics somersault cartwheel', 'activity'], ['⛹️', 'Basketball dribble bouncing ball', 'activity'], ['🤾', 'Handball handball', 'activity'],
  ['🏌️', 'Golf golfing', 'activity'], ['🏄', 'Surfing surfing', 'activity'], ['🏊', 'Swimming swimming', 'activity'], ['🚣', 'Rowing boat rowing', 'activity'],
  ['🧗', 'Rock climbing climbing', 'activity'], ['🚴', 'Bicycle cycle cycling biking', 'activity'], ['🚵', 'Mountain bike mountain biking', 'activity'], ['🏆', 'Trophy win trophy win', 'activity'],
  ['🥇', 'Gold medal 1st place gold medal first', 'activity'], ['🥈', 'Silver medal 2nd place silver medal second', 'activity'], ['🥉', 'Bronze medal 3rd place bronze medal third', 'activity'], ['🏅', 'Medal medal', 'activity'],
  ['🎖️', 'Decoration military medal', 'activity'], ['🎗️', 'Ribbon ribbon', 'activity'], ['🎫', 'Ticket ticket', 'activity'], ['🎟️', 'Admission ticket admission ticket', 'activity'],
  ['🎪', 'Circus circus', 'activity'], ['🎭', 'Theater performance mask theater', 'activity'], ['🎨', 'Art palette painting design art palette design', 'activity'], ['🎬', 'Movie slate movie clapper', 'activity'],
  ['🎤', 'Microphone song microphone sing', 'activity'], ['🎧', 'Headphones music headphone', 'activity'], ['🎼', 'Sheet music score', 'activity'], ['🎹', 'Piano keyboard piano keyboard', 'activity'],
  ['🥁', 'Drums drum', 'activity'], ['🎷', 'Saxophone saxophone', 'activity'], ['🎺', 'Trumpet trumpet', 'activity'], ['🎸', 'Guitar guitar', 'activity'],
  ['🎻', 'Violin violin', 'activity'], ['🎲', 'Dice random dice random', 'activity'], ['♟️', 'Chess piece chess pawn', 'activity'], ['🎯', 'Target dart target goal dart', 'activity'],
  ['🎳', 'Bowling bowling', 'activity'], ['🎮', 'Game pad video game', 'activity'], ['🎰', 'Slot machine slot machine', 'activity'], ['🧩', 'Puzzle piece puzzle', 'activity'],
  ['🪁', 'kite', 'activity'], ['🎈', 'Balloon balloon', 'activity'], ['🎉', 'Celebration party firecrackers party tada celebrate', 'activity'], ['🎊', 'Celebration confetti confetti', 'activity'],
  ['🎁', 'Gift gift present', 'activity'], ['🎀', 'Ribbon ribbon bow', 'activity'], ['🎃', 'Pumpkin Halloween pumpkin halloween', 'activity'], ['🎆', 'Fireworks fireworks', 'activity'],
  ['🎇', 'Flame sparkler', 'activity'], ['🧨', 'Firecracker firecracker', 'activity'], ['🧶', 'Yarn knitting yarn', 'activity'], ['🧵', 'Thread sewing thread', 'activity'],

  ['🚗', 'Car car', 'travel'], ['🚕', 'Taxi taxi', 'travel'], ['🚙', 'suv', 'travel'], ['🚌', 'Bus bus', 'travel'],
  ['🏎️', 'Race car racing car', 'travel'], ['🚓', 'Police car police car', 'travel'], ['🚑', 'Ambulance ambulance', 'travel'], ['🚒', 'Fire truck fire engine', 'travel'],
  ['🚐', 'Van minibus minibus', 'travel'], ['🚚', 'Truck delivery package truck delivery', 'travel'], ['🚛', 'Cargo truck lorry', 'travel'], ['🚜', 'Tractor tractor', 'travel'],
  ['🛵', 'Scooter scooter', 'travel'], ['🏍️', 'Motorcycle motorcycle', 'travel'], ['🚲', 'Bicycle bicycle bike', 'travel'], ['🛴', 'Kick scooter kick scooter', 'travel'],
  ['🚨', 'Warning light emergency alarm siren alert', 'travel'], ['🚥', 'Traffic light traffic light', 'travel'], ['🚦', 'Traffic light traffic light', 'travel'], ['🚧', 'Under construction construction', 'travel'],
  ['⛽', 'Gas station gas fuel', 'travel'], ['🚏', 'Bus stop bus stop', 'travel'], ['🚃', 'Tram train railway car', 'travel'], ['🚄', 'High-speed train ktx train bullet train', 'travel'],
  ['🚅', 'High-speed train Shinkansen bullet train', 'travel'], ['🚆', 'Train train', 'travel'], ['🚇', 'Subway subway metro', 'travel'], ['🚉', 'station', 'travel'],
  ['🚂', 'Steam locomotive locomotive', 'travel'], ['✈️', 'Airplane travel airplane travel', 'travel'], ['🛫', 'Takeoff departure departure', 'travel'], ['🛬', 'Landing arrival arrival', 'travel'],
  ['🚁', 'Helicopter helicopter', 'travel'], ['🚀', 'Rocket launch rocket launch', 'travel'], ['🛸', 'UFO ufo', 'travel'], ['🛰️', 'Satellite satellite', 'travel'],
  ['⛵', 'Yacht sailboat sailboat', 'travel'], ['🚤', 'Boat speedboat', 'travel'], ['🛳️', 'Passenger ship cruise cruise ship', 'travel'], ['🚢', 'Ship ship', 'travel'],
  ['⚓', 'anchor', 'travel'], ['🗺️', 'Map map', 'travel'], ['🧭', 'Compass compass', 'travel'], ['🗿', 'Moai moai', 'travel'],
  ['🗽', 'Statue of Liberty statue of liberty', 'travel'], ['🗼', 'Tokyo Tower tower', 'travel'], ['🏰', 'castle', 'travel'], ['🏯', 'Japanese castle castle', 'travel'],
  ['🏟️', 'Stadium stadium', 'travel'], ['🎡', 'Ferris wheel ferris wheel', 'travel'], ['🎢', 'Roller coaster roller coaster', 'travel'], ['🎠', 'Carousel carousel', 'travel'],
  ['⛲', 'Fountain fountain', 'travel'], ['⛱️', 'Parasol beach beach umbrella', 'travel'], ['🏖️', 'Beach seaside vacation beach vacation', 'travel'], ['🏝️', 'Island deserted island island', 'travel'],
  ['🏜️', 'Desert desert', 'travel'], ['🌋', 'Volcano volcano', 'travel'], ['⛰️', 'mountain', 'travel'], ['🏔️', 'Snowy mountain snow mountain', 'travel'],
  ['🗻', 'Mount Fuji mount fuji', 'travel'], ['🏕️', 'Camping camping', 'travel'], ['⛺', 'Tent tent', 'travel'], ['🏠', 'home house', 'travel'],
  ['🏡', 'House garden house garden', 'travel'], ['🏘️', 'Residential area village houses', 'travel'], ['🏗️', 'Construction crane construction', 'travel'], ['🏭', 'Factory factory', 'travel'],
  ['🏢', 'Company building office office building', 'travel'], ['🏬', 'Department store department store', 'travel'], ['🏣', 'Post office post office', 'travel'], ['🏥', 'Hospital hospital', 'travel'],
  ['🏦', 'Bank bank', 'travel'], ['🏨', 'Hotel hotel', 'travel'], ['🏪', 'Convenience store convenience store', 'travel'], ['🏫', 'School school', 'travel'],
  ['🏛️', 'Museum government office classical building classical building museum', 'travel'], ['⛪', 'Church church', 'travel'], ['🕌', 'Mosque mosque', 'travel'], ['⛩️', 'Shrine shrine', 'travel'],
  ['🛣️', 'Highway motorway', 'travel'], ['🛤️', 'Railroad track railway track', 'travel'], ['🌅', 'Sunrise sunrise', 'travel'], ['🌄', 'Mountain sunrise sunrise mountains', 'travel'],
  ['🌠', 'Shooting star shooting star', 'travel'], ['🌇', 'Sunset city sunset city', 'travel'], ['🌆', 'Evening city cityscape dusk', 'travel'], ['🏙️', 'City cityscape', 'travel'],
  ['🌃', 'Night city night view night city', 'travel'], ['🌌', 'Milky Way universe milky way galaxy', 'travel'], ['🌉', 'Bridge night view bridge night', 'travel'], ['🧳', 'Travel bag carrier luggage', 'travel'],

  ['⌚', 'Wristwatch watch', 'objects'], ['📱', 'Mobile phone smartphone mobile phone mobile', 'objects'], ['💻', 'Laptop computer laptop computer', 'objects'], ['⌨️', 'Keyboard keyboard', 'objects'],
  ['🖥️', 'Computer monitor desktop', 'objects'], ['🖨️', 'Printer print printer', 'objects'], ['🖱️', 'Mouse mouse', 'objects'], ['💽', 'Disk minidisc', 'objects'],
  ['💾', 'Save floppy disk save floppy', 'objects'], ['💿', 'CD cd disc', 'objects'], ['📷', 'Camera photo camera photo', 'objects'], ['📸', 'Camera flash photo camera flash', 'objects'],
  ['📹', 'Video camera video video camera', 'objects'], ['🎥', 'Movie camera filming movie camera', 'objects'], ['📞', 'Telephone handset phone call', 'objects'], ['☎️', 'Phone telephone', 'objects'],
  ['📟', 'Pager pager', 'objects'], ['📠', 'Fax fax', 'objects'], ['📺', 'Television TV tv', 'objects'], ['📻', 'Radio radio', 'objects'],
  ['🎙️', 'Microphone recording podcast studio microphone podcast', 'objects'], ['⏱️', 'Stopwatch stopwatch', 'objects'], ['⏲️', 'Timer timer', 'objects'], ['⏰', 'Alarm clock alarm clock', 'objects'],
  ['🕰️', 'Table clock clock', 'objects'], ['⌛', 'Hourglass hourglass', 'objects'], ['⏳', 'Hourglass waiting In progress hourglass waiting', 'objects'], ['📡', 'Antenna satellite satellite antenna', 'objects'],
  ['🔋', 'Battery battery', 'objects'], ['🔌', 'Plug power connection plug', 'objects'], ['💡', 'Light bulb idea bulb idea', 'objects'], ['🔦', 'Flashlight flashlight', 'objects'],
  ['🕯️', 'Candlelight candle candle', 'objects'], ['🧯', 'Fire extinguisher fire extinguisher', 'objects'], ['🛢️', 'Drum oil oil drum', 'objects'], ['💸', 'Money wings spending money wings', 'objects'],
  ['💵', 'Dollar bill money dollar money', 'objects'], ['💴', 'Yen banknote yen', 'objects'], ['💶', 'Euro banknote euro', 'objects'], ['💷', 'Pound banknote pound', 'objects'],
  ['💰', 'Money bag budget money bag budget', 'objects'], ['💳', 'Credit card payment credit card payment', 'objects'], ['🧾', 'Receipt receipt', 'objects'], ['⚖️', 'Scale law balance scale law balance', 'objects'],
  ['🧰', 'Toolbox tools toolbox', 'objects'], ['🔧', 'Wrench spanner settings wrench', 'objects'], ['🔨', 'Hammer hammer', 'objects'], ['⚒️', 'Hammer pickaxe hammer pick', 'objects'],
  ['🛠️', 'Tool repair tools tools', 'objects'], ['⛏️', 'Pickaxe pick', 'objects'], ['🔩', 'Bolt nut nut bolt', 'objects'], ['⚙️', 'Gear settings gear settings', 'objects'],
  ['🧱', 'Brick brick', 'objects'], ['⛓️', 'Chain chains', 'objects'], ['🧲', 'Magnet magnet', 'objects'], ['🔫', 'Water gun gun pistol', 'objects'],
  ['💣', 'Bomb bomb', 'objects'], ['🔪', 'Knife kitchen knife knife', 'objects'], ['🗡️', 'Dagger dagger', 'objects'], ['⚔️', 'Knife sword battle swords', 'objects'],
  ['🛡️', 'Shield security shield security', 'objects'], ['🔮', 'Crystal ball prediction crystal ball', 'objects'], ['📿', 'Prayer beads rosary beads', 'objects'], ['🧿', 'Amulet nazar nazar amulet', 'objects'],
  ['💈', 'Barbershop barber', 'objects'], ['⚗️', 'Distiller chemistry alembic', 'objects'], ['🔭', 'Telescope telescope', 'objects'], ['🔬', 'Microscope research science microscope science', 'objects'],
  ['🧪', 'Test tube experiment Test test tube experiment', 'objects'], ['🧫', 'Petri dish petri dish', 'objects'], ['🧬', 'DNA gene dna', 'objects'], ['💊', 'Pill medicine pill medicine', 'objects'],
  ['💉', 'Injection vaccine syringe vaccine', 'objects'], ['🩺', 'Stethoscope medical examination stethoscope', 'objects'], ['🩹', 'Adhesive bandage bandage', 'objects'], ['🌡️', 'Thermometer thermometer', 'objects'],
  ['🧹', 'Broom cleaning broom clean', 'objects'], ['🧺', 'Basket basket', 'objects'], ['🧻', 'Tissue paper toilet paper', 'objects'], ['🚽', 'Toilet bathroom toilet', 'objects'],
  ['🚿', 'Shower shower', 'objects'], ['🛁', 'Bathtub bath bathtub', 'objects'], ['🧼', 'Soap soap', 'objects'], ['🧽', 'Sponge sponge', 'objects'],
  ['🧴', 'Lotion bottle lotion bottle', 'objects'], ['🛎️', 'Call bell bell service', 'objects'], ['🔑', 'Key key', 'objects'], ['🗝️', 'Old key old key', 'objects'],
  ['🚪', 'door', 'objects'], ['🛋️', 'Sofa sofa couch', 'objects'], ['🛏️', 'Bed bed', 'objects'], ['🧸', 'Teddy bear doll teddy bear', 'objects'],
  ['🖼️', 'Framed picture picture frame', 'objects'], ['🛍️', 'Shopping bag shopping shopping bags', 'objects'], ['🛒', 'Shopping cart shopping shopping cart', 'objects'], ['📦', 'Box delivery package package box', 'objects'],
  ['✉️', 'Letter envelope Email envelope mail', 'objects'], ['📧', 'Email email', 'objects'], ['📩', 'Received letter envelope arrow', 'objects'], ['📨', 'Incoming letter incoming envelope', 'objects'],
  ['💌', 'Love letter love letter', 'objects'], ['📥', 'Inbox incoming download inbox', 'objects'], ['📤', 'Sent box outgoing upload outbox', 'objects'], ['📫', 'Mailbox mailbox', 'objects'],
  ['📮', 'Post box postbox', 'objects'], ['📯', 'Trumpet postal horn', 'objects'], ['📜', 'Scroll Document scroll', 'objects'], ['📃', 'Document Page page curl', 'objects'],
  ['📄', 'Document page paper page document', 'objects'], ['📑', 'Bookmark tab Document bookmark tabs', 'objects'], ['📊', 'Bar graph chart statistics bar chart', 'objects'], ['📈', 'Rising graph growth chart up growth', 'objects'],
  ['📉', 'Falling graph decline chart down', 'objects'], ['🗒️', 'Notepad notebook notepad', 'objects'], ['🗓️', 'Calendar schedule calendar', 'objects'], ['📆', 'Calendar Date calendar date', 'objects'],
  ['📅', 'Calendar schedule calendar', 'objects'], ['🗑️', 'Trash can delete trash', 'objects'], ['📇', 'Card index business card card index', 'objects'], ['🗃️', 'Card file box storage card file box', 'objects'],
  ['🗳️', 'Ballot box ballot box', 'objects'], ['🗄️', 'Document cabinet file cabinet file cabinet', 'objects'], ['📋', 'Clipboard list clipboard', 'objects'], ['📁', 'Folder folder', 'objects'],
  ['📂', 'Open folder open folder', 'objects'], ['🗂️', 'Index Category database dividers database', 'objects'], ['🗞️', 'Newspaper news newspaper', 'objects'], ['📰', 'Newspaper news article newspaper news', 'objects'],
  ['📓', 'Notebook notebook', 'objects'], ['📔', 'Notebook notebook', 'objects'], ['📒', 'Ledger Note ledger', 'objects'], ['📕', 'Red book closed book red', 'objects'],
  ['📗', 'Green book green book', 'objects'], ['📘', 'Blue book blue book', 'objects'], ['📙', 'Orange book orange book', 'objects'], ['📚', 'Book reading books library', 'objects'],
  ['📖', 'Open book reading open book read', 'objects'], ['🔖', 'Bookmark bookmark', 'objects'], ['🧷', 'Clothespin safety pin', 'objects'], ['🔗', 'Link connection link', 'objects'],
  ['📎', 'Clip attachment paperclip attach', 'objects'], ['🖇️', 'Clip connection paperclips', 'objects'], ['📐', 'Set square triangular ruler', 'objects'], ['📏', 'ruler', 'objects'],
  ['🧮', 'Abacus calculation abacus', 'objects'], ['📌', 'Pushpin pin fixed pushpin pin', 'objects'], ['📍', 'Location pin place round pushpin location', 'objects'], ['✂️', 'Scissors cutting scissors cut', 'objects'],
  ['🖊️', 'pen', 'objects'], ['🖋️', 'Fountain pen fountain pen', 'objects'], ['✒️', 'Pen nib nib', 'objects'], ['🖌️', 'paintbrush', 'objects'],
  ['🖍️', 'Crayon crayon', 'objects'], ['📝', 'Memo Note writing memo note write', 'objects'], ['✏️', 'Pencil edit pencil edit', 'objects'], ['🔍', 'Magnifying glass search find search magnifier', 'objects'],
  ['🔎', 'Magnifying glass search search', 'objects'], ['🔏', 'Lock pen locked pen', 'objects'], ['🔐', 'Lock key locked key', 'objects'], ['🔒', 'Lock padlock security lock locked', 'objects'],
  ['🔓', 'Unlock open unlock', 'objects'], ['🏷️', 'Tag label tag tag label', 'objects'], ['🔔', 'Bell notification bell notification', 'objects'], ['🔕', 'Notification off mute bell off mute', 'objects'],
  ['📣', 'Megaphone cheering megaphone', 'objects'], ['📢', 'Megaphone announcement loudspeaker announcement', 'objects'], ['🔈', 'Speaker sound speaker', 'objects'], ['🔊', 'Speaker loud sound loud', 'objects'],
  ['🔇', 'Mute mute', 'objects'], ['🎵', 'Musical note music music note', 'objects'], ['🎶', 'Musical note music song music notes', 'objects'], ['🪑', 'Chair chair', 'objects'],

  ['❤️', 'Red heart love red heart love', 'symbols'], ['🧡', 'Orange heart orange heart', 'symbols'], ['💛', 'Yellow heart yellow heart', 'symbols'], ['💚', 'Green heart green heart', 'symbols'],
  ['💙', 'Blue heart blue heart', 'symbols'], ['💜', 'Purple heart purple heart', 'symbols'], ['🖤', 'Black heart black heart', 'symbols'], ['🤍', 'White heart white heart', 'symbols'],
  ['🤎', 'Brown heart brown heart', 'symbols'], ['💔', 'Broken heart breakup broken heart', 'symbols'], ['❣️', 'Heart exclamation mark heart exclamation', 'symbols'], ['💕', 'Two hearts two hearts', 'symbols'],
  ['💞', 'Revolving heart revolving hearts', 'symbols'], ['💓', 'Pounding heart beating heart', 'symbols'], ['💗', 'Growing heart growing heart', 'symbols'], ['💖', 'Sparkling heart sparkling heart', 'symbols'],
  ['💘', 'Arrow heart cupid heart arrow', 'symbols'], ['💝', 'Ribbon heart gift heart ribbon', 'symbols'], ['💟', 'Heart decoration heart decoration', 'symbols'], ['☮️', 'Peace peace', 'symbols'],
  ['☯️', 'Yin yang taegeuk yin yang', 'symbols'], ['♻️', 'Recycling recycle', 'symbols'], ['⚜️', 'Lily crest fleur de lis', 'symbols'], ['🔰', 'Beginner beginner', 'symbols'],
  ['⚛️', 'Atom atom', 'symbols'], ['☢️', 'Radioactive radioactive', 'symbols'], ['☣️', 'Biohazard biohazard', 'symbols'], ['🆚', 'Battle VS vs versus', 'symbols'],
  ['💮', 'Well done flower white flower', 'symbols'], ['🉐', 'Gain bargain', 'symbols'], ['㊙️', 'Secret secret', 'symbols'], ['㊗️', 'Congratulations congratulations', 'symbols'],
  ['🅰️', 'A a', 'symbols'], ['🅱️', 'b', 'symbols'], ['🆎', 'AB ab', 'symbols'], ['🅾️', 'o', 'symbols'],
  ['🆑', 'Clear cl clear', 'symbols'], ['🆘', 'SOS rescue help sos help', 'symbols'], ['❌', 'X cancel wrong cross x no', 'symbols'], ['⭕', 'Circle correct circle o', 'symbols'],
  ['🛑', 'Stop halt stop', 'symbols'], ['⛔', 'No entry no entry', 'symbols'], ['📛', 'Name tag name badge', 'symbols'], ['🚫', 'Forbidden prohibited', 'symbols'],
  ['💯', '100-point perfect hundred', 'symbols'], ['💢', 'Angry throbbing anger', 'symbols'], ['♨️', 'Hot spring hot springs', 'symbols'], ['🚷', 'No walking no pedestrians', 'symbols'],
  ['🚭', 'No smoking no smoking', 'symbols'], ['❗', 'Exclamation mark important exclamation important', 'symbols'], ['❕', 'White exclamation mark white exclamation', 'symbols'], ['❓', 'Question mark question question', 'symbols'],
  ['❔', 'White question mark white question', 'symbols'], ['‼️', 'Two exclamation marks double exclamation', 'symbols'], ['⁉️', 'Exclamation question mark interrobang', 'symbols'], ['⚠️', 'Warning caution warning', 'symbols'],
  ['🚸', 'Child protection children crossing', 'symbols'], ['🔱', 'Trident trident', 'symbols'], ['✅', 'Check done confirm check done', 'symbols'], ['☑️', 'Checkbox done checkbox', 'symbols'],
  ['✔️', 'Check mark check mark', 'symbols'], ['❎', 'X button cross button', 'symbols'], ['➕', 'Plus addition plus add', 'symbols'], ['➖', 'Minus subtraction minus', 'symbols'],
  ['➗', 'Division divide', 'symbols'], ['✖️', 'Multiplication multiply', 'symbols'], ['♾️', 'Infinity infinity', 'symbols'], ['💲', 'Dollar sign dollar sign', 'symbols'],
  ['💱', 'Currency exchange currency exchange', 'symbols'], ['™️', 'Trademark trademark', 'symbols'], ['©️', 'Copyright copyright', 'symbols'], ['®️', 'Registered trademark registered', 'symbols'],
  ['〰️', 'Wave wavy dash', 'symbols'], ['➰', 'Ring curly loop', 'symbols'], ['🔚', 'end', 'symbols'], ['🔙', 'Back back', 'symbols'],
  ['🔛', 'On on', 'symbols'], ['🔝', 'Up to top top', 'symbols'], ['🔜', 'soon', 'symbols'], ['🌐', 'Globe internet web globe web internet', 'symbols'],
  ['Ⓜ️', 'm circle', 'symbols'], ['🏧', 'Cash machine ATM atm', 'symbols'], ['♿', 'Wheelchair disabled wheelchair', 'symbols'], ['🅿️', 'Parking parking', 'symbols'],
  ['🚹', 'Men restroom mens', 'symbols'], ['🚺', 'Women restroom womens', 'symbols'], ['🚻', 'Restroom restroom', 'symbols'], ['🚾', 'Restroom wc', 'symbols'],
  ['ℹ️', 'Information guide information info', 'symbols'], ['🔤', 'Alphabet abc', 'symbols'], ['🔡', 'Lowercase lowercase', 'symbols'], ['🔠', 'Uppercase uppercase', 'symbols'],
  ['🆖', 'NG ng', 'symbols'], ['🆗', 'OK ok', 'symbols'], ['🆙', 'up', 'symbols'], ['🆒', 'cool', 'symbols'],
  ['🆕', 'New new', 'symbols'], ['🆓', 'Free free', 'symbols'], ['0️⃣', 'Number 0 zero zero', 'symbols'], ['1️⃣', 'Number 1 one one', 'symbols'],
  ['2️⃣', 'Number 2 two two', 'symbols'], ['3️⃣', 'Number 3 three three', 'symbols'], ['4️⃣', 'Number 4 four four', 'symbols'], ['5️⃣', 'Number 5 five five', 'symbols'],
  ['6️⃣', 'Number 6 six six', 'symbols'], ['7️⃣', 'Number 7 seven seven', 'symbols'], ['8️⃣', 'Number 8 eight eight', 'symbols'], ['9️⃣', 'Number 9 nine nine', 'symbols'],
  ['🔟', 'Number 10 ten ten', 'symbols'], ['🔢', 'Number 1234 numbers', 'symbols'], ['#️⃣', 'Sharp hash hash', 'symbols'], ['*️⃣', 'Asterisk asterisk', 'symbols'],
  ['▶️', 'Play play', 'symbols'], ['⏸️', 'Pause pause', 'symbols'], ['⏯️', 'Play pause play pause', 'symbols'], ['⏹️', 'Stop stop', 'symbols'],
  ['⏺️', 'Record record', 'symbols'], ['⏭️', 'Next track next track', 'symbols'], ['⏮️', 'Previous track previous track', 'symbols'], ['⏩', 'Fast forward fast forward', 'symbols'],
  ['⏪', 'Rewind rewind', 'symbols'], ['🔼', 'Up button up button', 'symbols'], ['🔽', 'Down button down button', 'symbols'], ['➡️', 'Right arrow right arrow', 'symbols'],
  ['⬅️', 'Left arrow left arrow', 'symbols'], ['⬆️', 'Up arrow up arrow', 'symbols'], ['⬇️', 'Down arrow down arrow', 'symbols'], ['↗️', 'Up-right arrow up right arrow', 'symbols'],
  ['↘️', 'Down-right arrow down right arrow', 'symbols'], ['↙️', 'Down-left arrow down left arrow', 'symbols'], ['↖️', 'Up-left arrow up left arrow', 'symbols'], ['↕️', 'Up-down arrow up down arrow', 'symbols'],
  ['↔️', 'Left-right arrow left right arrow', 'symbols'], ['↪️', 'Right curved arrow right hook', 'symbols'], ['↩️', 'Undo left curve return undo', 'symbols'], ['⤴️', 'Upward curved arrow arrow up', 'symbols'],
  ['⤵️', 'Downward curved arrow arrow down', 'symbols'], ['🔀', 'Shuffle shuffle', 'symbols'], ['🔁', 'Repeat repeat', 'symbols'], ['🔂', 'Repeat one track repeat one', 'symbols'],
  ['🔄', 'Refresh Sync refresh sync', 'symbols'], ['🔃', 'Clockwise refresh clockwise reload', 'symbols'], ['🔅', 'Low brightness dim', 'symbols'], ['🔆', 'High brightness bright', 'symbols'],
  ['📶', 'Signal antenna signal', 'symbols'], ['📳', 'Vibration vibration', 'symbols'], ['📴', 'Mobile phone off phone off', 'symbols'], ['♀️', 'Female female', 'symbols'],
  ['♂️', 'Male male', 'symbols'], ['⚕️', 'Medical medical', 'symbols'], ['🔴', 'Red circle red circle', 'symbols'], ['🟠', 'Orange circle orange circle', 'symbols'],
  ['🟡', 'Yellow circle yellow circle', 'symbols'], ['🟢', 'Green circle green circle', 'symbols'], ['🔵', 'Blue circle blue circle', 'symbols'], ['🟣', 'Purple circle purple circle', 'symbols'],
  ['🟤', 'Brown circle brown circle', 'symbols'], ['⚫', 'Black circle black circle', 'symbols'], ['⚪', 'White circle white circle', 'symbols'], ['🟥', 'Red square red square', 'symbols'],
  ['🟧', 'Orange square orange square', 'symbols'], ['🟨', 'Yellow square yellow square', 'symbols'], ['🟩', 'Green square green square', 'symbols'], ['🟦', 'Blue square blue square', 'symbols'],
  ['🟪', 'Purple square purple square', 'symbols'], ['🟫', 'Brown square brown square', 'symbols'], ['⬛', 'Black square black square', 'symbols'], ['⬜', 'White square white square', 'symbols'],
  ['🔶', 'Orange diamond orange diamond', 'symbols'], ['🔷', 'Blue diamond blue diamond', 'symbols'], ['🔺', 'Red triangle red triangle', 'symbols'], ['🔻', 'Red inverted triangle red triangle down', 'symbols'],
  ['💠', 'Diamond flower diamond dot', 'symbols'], ['🔘', 'Radio button radio button', 'symbols'], ['💬', 'Speech bubble comment conversation speech comment chat', 'symbols'], ['💭', 'Thought bubble thought', 'symbols'],
  ['🗯️', 'Angry speech bubble anger bubble', 'symbols'], ['💤', 'Sleep snoring zzz sleep', 'symbols'], ['♠️', 'Spade spade', 'symbols'], ['♣️', 'Clover club', 'symbols'],
  ['♥️', 'Heart card heart suit', 'symbols'], ['♦️', 'Diamond card diamond suit', 'symbols'], ['🃏', 'Joker joker', 'symbols'], ['🀄', 'Mahjong mahjong', 'symbols'],
  ['🕐', '1Hour clock time one oclock time', 'symbols'], ['🕒', '3Hour clock time three oclock time', 'symbols'], ['🕕', '6Hour clock time six oclock time', 'symbols'], ['🕘', '9Hour clock time nine oclock time', 'symbols'],
  ['🕛', '12Hour clock noon midnight twelve oclock time', 'symbols'],

  ['🏁', 'Checkered flag finish complete checkered flag finish', 'flags'], ['🚩', 'Red flag mark red flag', 'flags'], ['🎌', 'Crossed flags crossed flags', 'flags'], ['🏴', 'Black flag black flag', 'flags'],
  ['🏳️', 'White flag white flag', 'flags'], ['🏳️‍🌈', 'Rainbow flag rainbow flag pride', 'flags'], ['🏴‍☠️', 'Pirate flag pirate flag', 'flags'], ['🇰🇷', 'Korea Republic of Korea taegeukgi korea kr', 'flags'],
  ['🇰🇵', 'North Korea north korea kp', 'flags'], ['🇺🇸', 'United States united states usa us', 'flags'], ['🇯🇵', 'Japan japan jp', 'flags'], ['🇨🇳', 'China china cn', 'flags'],
  ['🇹🇼', 'Taiwan taiwan tw', 'flags'], ['🇭🇰', 'Hong Kong hong kong hk', 'flags'], ['🇬🇧', 'United Kingdom united kingdom uk gb', 'flags'], ['🇫🇷', 'France france fr', 'flags'],
  ['🇩🇪', 'Germany germany de', 'flags'], ['🇮🇹', 'Italy italy it', 'flags'], ['🇪🇸', 'Spain spain es', 'flags'], ['🇵🇹', 'Portugal portugal pt', 'flags'],
  ['🇳🇱', 'Netherlands netherlands nl', 'flags'], ['🇧🇪', 'Belgium belgium be', 'flags'], ['🇨🇭', 'Switzerland switzerland ch', 'flags'], ['🇦🇹', 'Austria austria at', 'flags'],
  ['🇸🇪', 'Sweden sweden se', 'flags'], ['🇳🇴', 'Norway norway no', 'flags'], ['🇩🇰', 'Denmark denmark dk', 'flags'], ['🇫🇮', 'Finland finland fi', 'flags'],
  ['🇮🇪', 'Ireland ireland ie', 'flags'], ['🇵🇱', 'Poland poland pl', 'flags'], ['🇨🇿', 'Czechia czechia cz', 'flags'], ['🇬🇷', 'Greece greece gr', 'flags'],
  ['🇹🇷', 'Türkiye Turkey turkey tr', 'flags'], ['🇷🇺', 'Russia russia ru', 'flags'], ['🇺🇦', 'Ukraine ukraine ua', 'flags'], ['🇨🇦', 'Canada canada ca', 'flags'],
  ['🇲🇽', 'Mexico mexico mx', 'flags'], ['🇧🇷', 'Brazil brazil br', 'flags'], ['🇦🇷', 'Argentina argentina ar', 'flags'], ['🇨🇱', 'Chile chile cl', 'flags'],
  ['🇦🇺', 'Australia Australia australia au', 'flags'], ['🇳🇿', 'New Zealand new zealand nz', 'flags'], ['🇮🇳', 'India india in', 'flags'], ['🇮🇩', 'Indonesia indonesia id', 'flags'],
  ['🇹🇭', 'Thailand thailand th', 'flags'], ['🇻🇳', 'Vietnam vietnam vn', 'flags'], ['🇵🇭', 'Philippines philippines ph', 'flags'], ['🇲🇾', 'Malaysia malaysia my', 'flags'],
  ['🇸🇬', 'Singapore singapore sg', 'flags'], ['🇲🇳', 'Mongolia mongolia mn', 'flags'], ['🇸🇦', 'Saudi Arabia saudi arabia sa', 'flags'], ['🇦🇪', 'United Arab Emirates uae ae', 'flags'],
  ['🇮🇱', 'Israel israel il', 'flags'], ['🇪🇬', 'Egypt egypt eg', 'flags'], ['🇿🇦', 'Republic of South Africa South Africa south africa za', 'flags'], ['🇳🇬', 'Nigeria nigeria ng', 'flags'],
  ['🇰🇪', 'Kenya kenya ke', 'flags'], ['🇪🇺', 'European Union european union eu', 'flags'], ['🇺🇳', 'UN United Nations united nations un', 'flags'],
]
const EMOJI_CATS = [['people', '😀', tt('Smileys & people')], ['nature', '🌿', tt('Animals & nature')], ['food', '🍔', tt('Food & drink')], ['activity', '⚽', tt('Activities')],
  ['travel', '✈️', tt('Travel & places')], ['objects', '💡', tt('Objects')], ['symbols', '🔣', tt('Symbols')], ['flags', '🏳️', tt('Flags')]]
const RECENT_EMOJI_KEY = 'offidia:emoji-recent'
/** Words from an emoji keywords shown on screen: all of them for a Korean UI, non-Hangul words for other languages (all when none). Search always uses every word. */
function emojiWords(e) {
  const all = e[1].split(' ').filter(Boolean)
  if (UI_LANG === 'ko') return all
  const en = all.filter((w) => !/[\uac00-\ud7a3]/.test(w))
  return en.length ? en : all
}
function searchEmoji(q) {
  const terms = str(q).trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return []
  return EMOJI_DATA.filter((e) => e[0] === terms[0] || terms.every((t) => e[1].includes(t)))
}
const ICON_TAB_KEY = 'offidia:icon-tab'
/** Icon picker: emoji (search, categories, recent, random), line icons (Lucide -- search, color, recent), image upload.
 *  onPick(emoji | 'icon:name:color' | 'asset:key' | 'https://...'). The first tab shown is the one picked last time (emoji . icons) */
function openEmojiPicker(anchor, onPick, { onRemove = null, image = true } = {}) {
  const pick = (em) => {
    closeMenu()
    if (isPageIcon(em)) {
      const name = pageIconOf(em).name
      lsSet(PI_RECENT_KEY, [em, ...lsGet(PI_RECENT_KEY, []).filter((x) => isPageIcon(x) && pageIconOf(x).name !== name)].slice(0, 20))
      lsSet(ICON_TAB_KEY, 'icon')
    } else if (!isIconImg(em)) {
      lsSet(RECENT_EMOJI_KEY, [em, ...lsGet(RECENT_EMOJI_KEY, []).filter((x) => x !== em)].slice(0, 20))
      lsSet(ICON_TAB_KEY, 'emoji')
    }
    onPick(em)
  }
  const emojiTab = () => {
    const input = h('input', { type: 'text', placeholder: tt('Search (e.g. book, heart, rocket)'), spellcheck: 'false', 'aria-label': tt('Search emoji') })
    const cats = h('div', { class: 'ep-cats' })
    const scroll = h('div', { class: 'ep-scroll' })
    const cell = lazyEmoji(scroll) // Images go only into cells that will become visible
    const grid = (list) => h('div', { class: 'emoji-grid' }, list.map((e) => h('button', { title: emojiWords(e).join(' ') || null, onclick: () => pick(e[0]) }, cell(e[0]))))
    const jump = (key) => { const s = scroll.querySelector(`[data-cat="${key}"]`); if (s) scroll.scrollTop = s.offsetTop }
    const paint = () => {
      const q = input.value.trim()
      scroll.textContent = ''
      scroll.scrollTop = 0
      cats.hidden = !!q
      if (q) {
        const hits = searchEmoji(q), mine = searchCustomEmoji(q)
        if (mine.length) scroll.append(h('div', { class: 'ep-sec' }, tt('Custom emoji')), customEmojiGrid(mine, pick))
        if (hits.length) scroll.append(grid(hits)); else if (!mine.length) scroll.append(h('div', { class: 'ep-none' }, tt('No results')))
        return
      }
      const known = new Map(EMOJI_DATA.map((e) => [e[0], e]))
      const recent = lsGet(RECENT_EMOJI_KEY, []).filter((x) => typeof x === 'string' && x).map((x) => known.get(x) || [x, '', ''])
      if (recent.length) scroll.append(h('div', { class: 'ep-sec', dataset: { cat: 'recent' } }, tt('Recent')), grid(recent))
      const mine = customEmojis() // After recent items, before categories. In edit mode it shows even when empty, with a + button to add
      if (mine.length || S.mode === 'edit') scroll.append(h('div', { class: 'ep-sec', dataset: { cat: 'custom' } }, tt('Custom emoji')), customEmojiGrid(mine, pick, { add: true }))
      for (const [key, , label] of EMOJI_CATS) scroll.append(h('div', { class: 'ep-sec', dataset: { cat: key } }, label), grid(EMOJI_DATA.filter((e) => e[2] === key)))
      if (emojiArt.state !== 'off') scroll.append(h('div', { class: 'ep-credit' }, tt('Emoji art: Twemoji (Twitter, Inc and other contributors) · CC-BY 4.0')))
      cats.replaceChildren(...[recent.length && h('button', { title: tt('Recent'), onclick: () => jump('recent') }, svgIcon('clock')), mine.length && h('button', { title: tt('Custom emoji'), onclick: () => jump('custom') }, svgIcon('star')),
        ...EMOJI_CATS.map(([key, em, label]) => h('button', { title: label, onclick: () => jump(key) }, emojiNode(em)))].filter(Boolean))
    }
    input.addEventListener('input', paint)
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return
      e.preventDefault()
      const mine = searchCustomEmoji(input.value)[0], hit = searchEmoji(input.value)[0]
      if (mine) pick(mine.src) // The custom emoji section sits at the very top of results, so Enter picks it too
      else if (hit) pick(hit[0])
    })
    paint()
    return h('div', null,
      h('div', { class: 'ep-search' }, input, h('button', { class: 'ep-rand', title: tt('Random'), onclick: () => {
        const pool = EMOJI_DATA.filter((e) => e[2] !== 'flags' && e[2] !== 'symbols')
        pick(pool[Math.floor(Math.random() * pool.length)][0])
      } }, svgIcon('dices'))), cats, scroll)
  }
  const iconTab = () => {
    const input = h('input', { type: 'text', placeholder: tt('Search (e.g. home, calendar, rocket)'), spellcheck: 'false', 'aria-label': tt('Search icons') })
    let color = lsGet(PI_COLOR_KEY, '')
    if (!COLOR_NAMES.includes(color)) color = ''
    const scroll = h('div', { class: 'ep-scroll pi-scroll' })
    // Over 2000 cells, so images go only into cells that will become visible. All . search result cells (data-all) are drawn in the currently chosen color
    const valueOf = (b) => (b.dataset.all ? pageIconValue(b.dataset.n, color) : b.dataset.v)
    const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((ents) => {
      for (const en of ents) if (en.isIntersecting) { io.unobserve(en.target); en.target.replaceChildren(pageIconNode(valueOf(en.target))) }
    }, { root: scroll, rootMargin: '200px 0px' }) : null
    const cell = (v, all) => {
      const name = pageIconOf(v).name
      const b = h('button', { type: 'button', title: name, dataset: all ? { n: name, all: '1' } : { v, n: name }, onclick: () => pick(valueOf(b)) })
      if (io) io.observe(b); else b.append(pageIconNode(valueOf(b)))
      return b
    }
    const grid = (list, all) => h('div', { class: 'emoji-grid pi-grid' }, list.map((v) => cell(v, all)))
    const sws = h('div', { class: 'pi-colors', role: 'radiogroup', 'aria-label': tt('Icon color') })
    const paintSws = () => { for (const b of sws.children) { const on = b.dataset.c === color; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)) } }
    sws.append(...['', ...COLOR_NAMES].map((c) => h('button', { class: 'pi-sw', type: 'button', role: 'radio', dataset: { c }, title: c ? COLOR_LABEL[c] : tt('Default'), 'aria-label': c ? COLOR_LABEL[c] : tt('Default'), onclick: () => {
      color = c
      lsSet(PI_COLOR_KEY, c)
      paintSws()
      for (const s of scroll.querySelectorAll('[data-all] .pgi')) { if (c) s.dataset.c = c; else delete s.dataset.c }
    } })))
    paintSws()
    const paint = () => {
      scroll.textContent = ''
      scroll.scrollTop = 0
      if (piArt.state !== 'ready') {
        scroll.append(h('div', { class: 'ep-none' }, piArt.state === 'off' ? tt("This browser cannot unpack the icon set") : tt('Loading icons…')))
        if (piArt.state !== 'off') loadPageIcons().then(() => { if (scroll.isConnected) paint() })
        return
      }
      const q = input.value.trim()
      if (q) {
        const hits = searchPageIcons(q)
        scroll.append(hits.length ? grid(hits.map((n) => pageIconValue(n)), true) : h('div', { class: 'ep-none' }, tt('No results')))
        return
      }
      const recent = lsGet(PI_RECENT_KEY, []).filter((v) => isPageIcon(v) && pageIconOf(v).name)
      if (recent.length) scroll.append(h('div', { class: 'ep-sec' }, tt('Recent')), grid(recent, false))
      scroll.append(h('div', { class: 'ep-sec' }, tt('Suggested')), grid(PI_FEATURED.map((n) => pageIconValue(n)), true),
        h('div', { class: 'ep-sec' }, tt('All icons')), grid(PI_NAMES.map((n) => pageIconValue(n)), true),
        h('div', { class: 'ep-credit' }, tt('Icons: Lucide (Lucide Contributors) · ISC License')))
    }
    input.addEventListener('input', paint)
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return
      e.preventDefault()
      const hit = searchPageIcons(input.value)[0]
      if (hit) pick(pageIconValue(hit, color))
    })
    paint()
    return h('div', null,
      h('div', { class: 'ep-search' }, input, h('button', { class: 'ep-rand', title: tt('Random'), onclick: () => {
        if (piArt.state === 'ready') pick(pageIconValue(PI_NAMES[Math.floor(Math.random() * PI_NAMES.length)], color))
      } }, svgIcon('dices'))), sws, scroll)
  }
  const uploadTab = () => h('div', { class: 'ep-up' },
    h('button', { class: 'primary', onclick: () => { closeMenu(); pickImages(async (f) => { if (f[0]) onPick(await iconToAsset(f[0])) }) } }, tt('Upload image')),
    urlRow(tt('Or paste an image URL…'), (v) => pick(v)),
    h('small', null, tt("Uploaded images are resized to a square and stored inside this HTML file (280×280 recommended). Images added by URL only appear when you're online.")))
  loadPageIcons() // Resolve it in advance before opening the icon tab
  openPicker(anchor, [{ label: tt('Emoji'), build: emojiTab, focus: 'input' }, { label: tt('Icons'), build: iconTab, focus: 'input' },
    image && { label: tt('Upload image'), build: uploadTab }].filter(Boolean), { onRemove, start: lsGet(ICON_TAB_KEY, '') === 'icon' ? 1 : 0 })
}

