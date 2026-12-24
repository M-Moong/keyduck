// What the character says, and when. Lines are [Korean, English] and must fit two rows of the bubble.
export type Line = readonly [string, string];

export const LINES = {
  start: [
    ["오늘도 같이 가볼까요?", "Shall we get going today?"],
    ["준비됐어요! 언제든 시작해요.", "Ready when you are!"],
    ["오늘은 어떤 리듬일까요?", "What's the rhythm today?"],
    ["제가 하나하나 세고 있을게요.", "I'll count every single one."],
    ["손가락 스트레칭부터 할까요?", "Finger stretches first?"],
    ["만나서 반가워요. 시작해 볼까요?", "Good to see you. Let's start!"],
  ],
  zero: [
    ["오늘 첫 키를 기다리고 있어요.", "Waiting for your first keystroke."],
    ["첫 키의 주인공은 누굴까요?", "Which key will be the first?"],
    ["아직 0타! 새하얀 하루예요.", "Zero so far. A fresh new day!"],
    ["아무 키나 톡, 눌러 볼까요?", "Go on, tap any key."],
  ],
  morning: [
    ["좋은 아침이에요! 잘 잤어요?", "Good morning! Sleep well?"],
    ["아침 타자 소리, 상쾌하네요.", "Morning typing sounds so fresh."],
    ["물 한 잔 마시고 시작해요.", "Have some water first."],
    ["오늘 할 일, 하나씩 해봐요.", "One thing at a time today."],
    ["일찍부터 부지런하네요!", "Busy already? Impressive!"],
  ],
  lunch: [
    ["점심은 챙겨 먹었어요?", "Did you have lunch?"],
    ["오늘 점심 메뉴가 궁금해요.", "What's for lunch today?"],
    ["밥심으로 타자 쳐요!", "Good food, good typing!"],
    ["배고프면 손도 느려져요.", "Hungry fingers type slowly."],
  ],
  afternoon: [
    ["나른한 오후, 같이 버텨요!", "Sleepy afternoon. Hang in there!"],
    ["간식 먹을 시간 아닌가요?", "Isn't it snack time?"],
    ["오후도 힘내 봐요!", "Let's power through the afternoon!"],
    ["커피 한 잔 어때요?", "How about a coffee?"],
    ["졸리면 잠깐 일어나 볼까요?", "Sleepy? Stand up for a moment."],
  ],
  evening: [
    ["오늘 하루도 수고했어요.", "You worked hard today."],
    ["저녁은 맛있는 거 먹어요.", "Have something tasty tonight."],
    ["이제 슬슬 마무리할까요?", "Time to start wrapping up?"],
    ["저녁에도 열심이네요!", "Still going this evening!"],
  ],
  night: [
    ["늦었어요. 무리하지 말아요.", "It's late. Take it easy."],
    ["밤에는 살살 쳐 주세요, 쉿!", "Type softly at night. Shh!"],
    ["이것만 하고 자기로 해요.", "Just this one, then bed. Deal?"],
    ["달님도 우릴 보고 있어요.", "The moon is watching us."],
    ["내일의 나에게 맡겨도 돼요.", "Tomorrow-you can handle it."],
  ],
  monday: [
    ["월요일이에요. 천천히 가요.", "It's Monday. Nice and slow."],
    ["월요일을 이겨내는 중!", "Beating Monday, key by key!"],
    ["이번 주도 잘 부탁해요.", "Here's to a good week."],
  ],
  friday: [
    ["금요일이다! 조금만 더!", "It's Friday! Almost there!"],
    ["주말이 코앞이에요.", "The weekend is so close."],
    ["금요일 손가락은 가볍네요.", "Friday fingers feel lighter."],
  ],
  weekend: [
    ["주말인데도 만났네요!", "Meeting on a weekend, huh?"],
    ["주말엔 쉬엄쉬엄 해요.", "Take it slow on the weekend."],
    ["노는 타자예요, 일 타자예요?", "Typing for fun or for work?"],
  ],
  chat: [
    ["타닥타닥, 이 소리 좋아요.", "Tap tap tap. I love that sound."],
    ["저 지금 열심히 세고 있어요.", "I'm counting as hard as I can."],
    ["지금 리듬 아주 좋아요!", "Nice rhythm you have there!"],
    ["뭘 쓰는지는 몰라도 멋져요.", "No idea what it is, but it's great."],
    ["어깨에 힘 빼고, 툭!", "Relax those shoulders."],
    ["키보드가 오늘 기분 좋대요.", "Your keyboard is happy today."],
    ["저도 손가락이 있었으면!", "I wish I had fingers too!"],
    ["한 타 한 타가 쌓이고 있어요.", "Every key adds up."],
    ["잘하고 있어요. 진짜로요.", "You're doing well. Really."],
    ["허리 펴고! 저처럼 반듯하게.", "Sit up straight, like me!"],
  ],
  fast: [
    ["손이 빠른데요? 신나요!", "Fast fingers! Great rhythm."],
    ["오, 속도 붙었어요!", "Ooh, you're speeding up!"],
    ["이 기세 그대로 가요!", "Keep that going!"],
    ["잠깐, 저도 따라갈게요!", "Wait, I'm catching up!"],
    ["타자가 춤을 추네요.", "Your keys are dancing."],
    ["집중력 최고예요!", "What focus!"],
  ],
  rush: [
    ["우와아, 흔들려요!", "Whoaaa, it's shaking!"],
    ["키보드에서 불나겠어요!", "The keyboard is on fire!"],
    ["헉헉, 너무 빨라요!", "Huff, puff! Too fast!"],
    ["혹시 피아니스트예요?", "Are you a pianist?"],
    ["꽉 잡아요! 전속력이에요!", "Hold on! Full speed!"],
    ["손가락이 안 보여요!", "I can't even see your fingers!"],
  ],
  idle: [
    ["잠깐 쉬어가요. 저도 졸려요.", "A little break. I'm sleepy too."],
    ["생각하는 중이에요?", "Thinking it over?"],
    ["조용하네요. 하암…", "So quiet. Yawn…"],
    ["천천히 해요. 기다릴게요.", "Take your time. I'll wait."],
    ["멍때리기도 필요해요.", "Zoning out is good for you."],
    ["먼 곳을 한번 바라봐요.", "Look at something far away."],
  ],
  back: [
    ["돌아왔네요! 기다렸어요.", "You're back! I waited."],
    ["어서 와요. 잘 쉬었어요?", "Welcome back. Good break?"],
    ["보고 싶었어요!", "I missed you!"],
    ["다시 시작해 볼까요?", "Shall we pick it up again?"],
    ["자리는 제가 지켰어요.", "I kept your seat warm."],
  ],
  long: [
    ["오래 앉아 있었어요. 쭉 펴요!", "That's a long sit. Stretch!"],
    ["손목 한번 돌려 줄까요?", "Roll your wrists a little?"],
    ["눈도 쉬어야 해요. 깜빡깜빡.", "Rest your eyes. Blink, blink."],
    ["물 마실 시간이에요!", "Time for some water!"],
    ["잠깐 일어나서 걸어 볼까요?", "How about a short walk?"],
  ],
  near: [
    ["{goal} 타가 코앞이에요!", "{goal} keys is so close!"],
    ["조금만 더 하면 {goal} 타!", "Just a bit more to {goal}!"],
    ["{goal} 타 축하 준비 중이에요.", "Getting the {goal} party ready."],
    ["{goal} 타, 저기 보여요!", "I can see {goal} from here!"],
  ],
  goal: [
    ["{goal} 타 돌파! 대단해요!", "{goal} keys! Really well done!"],
    ["해냈어요! {goal} 타예요!", "You did it! {goal} keys!"],
    ["{goal} 타라니, 박수 짝짝짝!", "{goal} keys! Round of applause!"],
    ["{goal} 타! 오늘의 주인공!", "{goal} keys! Star of the day!"],
  ],
  many: [
    ["오늘 정말 많이 쳤어요!", "You've typed so much today!"],
    ["손가락에게 상을 줘야겠어요.", "Your fingers deserve a medal."],
    ["이 정도면 키보드 덕후 인정!", "Certified keyboard geek!"],
    ["오늘 타수, 자랑해도 돼요.", "Today's count is worth a brag."],
  ],
  clicks: [
    ["클릭이 벌써 1,000번 넘었어요!", "Over 1,000 clicks already!"],
    ["딸깍딸깍, 마우스도 바쁘네요.", "Click click. Busy mouse!"],
    ["검지가 고생이 많아요.", "Your index finger works hard."],
  ],
  far: [
    ["마우스가 1km 넘게 걸었어요!", "Your mouse went over 1 km!"],
    ["마우스도 산책을 좋아하나 봐요.", "Your mouse loves a long walk."],
    ["마우스 발바닥 괜찮을까요?", "Are the mouse's feet okay?"],
  ],
  wheel: [
    ["휠이 빙글빙글, 어지러워요!", "Round and round. I'm dizzy!"],
    ["스크롤 여행 중이에요?", "On a scrolling trip?"],
    ["끝까지 내려가 볼 건가요?", "Going all the way down?"],
  ],
  backspace: [
    ["지워도 괜찮아요. 다시 쓰면 돼요.", "Erase away. You can redo it."],
    ["Backspace가 인기 많네요.", "Backspace is popular today."],
    ["고칠수록 좋아지는 거예요.", "Every fix makes it better."],
  ],
  space: [
    ["Space 바가 열일 중이에요.", "The space bar is working hard."],
    ["띄어쓰기 실력이 대단해요!", "What beautiful spacing!"],
    ["엄지손가락, 오늘도 수고해요.", "Nice work, thumbs."],
  ],
  enter: [
    ["Enter! 탁! 시원하네요.", "Enter! So satisfying."],
    ["Enter 치는 손맛, 알죠?", "Nothing beats hitting Enter."],
    ["결정이 빠른 편이군요?", "Quick decisions, huh?"],
  ],
  duck: [
    ["꽥! 오늘은 제가 셀게요.", "Quack! I'll do the counting."],
    ["오리는 왜 날 수 없을까", "Why can't ducks fly"],
    ["꽥꽥! 키보드 위가 제일 좋아요.", "Quack! I love it on the keys."],
    ["물 대신 키보드에서 첨벙!", "Splashing in keys, not water!"],
    ["뒤뚱뒤뚱, 그래도 빨라요. 꽥!", "I waddle, but I'm fast. Quack!"],
  ],
  dog: [
    ["멍! 같이 놀아요!", "Woof! Let's play!"],
    ["멍멍! 오늘도 최고예요!", "Woof woof! You're the best!"],
    ["꼬리가 멈추질 않아요, 멍!", "I can't stop wagging. Woof!"],
    ["타자 끝나면 산책 가요, 멍!", "Walk after typing? Woof!"],
  ],
  cat: [
    ["냥. 특별히 세어 줄게요.", "Meow. I'll count, just for you."],
    ["키보드는 원래 제 자리예요, 냥.", "The keyboard is my spot. Meow."],
    ["흥, 조금 잘 치네요. 냥.", "Hmph. Not bad. Meow."],
    ["간식 주면 더 잘 세요, 냥.", "I count better with treats. Meow."],
  ],
  stopped: [
    ["어? 지금 딴짓하는 거죠?", "Oh? Slacking off, are we?"],
    ["안 볼게요. 근데 다 알아요.", "I won't look. I know anyway."],
    ["사장님한테는 비밀로 해 줄게요.", "I won't tell your boss. Maybe."],
    ["또 쉬어요? 부럽다, 진짜.", "Another break? Must be nice."],
    ["일하는 척이라도 해 봐요~", "At least pretend to work~"],
    ["그 손, 지금 어디 가 있어요?", "And where are those hands now?"],
    ["눈 감아 줄게요. 딱 한 번만.", "I'll look away. Just this once."],
  ],
  settings: [
    ["설정은 여기서 바꿀 수 있어요.", "You can change things here."],
    ["마음에 드는 친구를 골라 봐요.", "Pick the friend you like."],
    ["취향대로 꾸며 주세요!", "Make it yours!"],
  ],
  // Second row of the milestone popup; one row only.
  popup: [
    ["정말 대단해요!", "Really well done!"],
    ["손가락에게 박수를!", "A hand for your hands!"],
    ["오늘 기세 최고예요!", "You're on a roll!"],
    ["잠깐 쉬어도 돼요.", "You've earned a break."],
    ["이 맛에 타자 치죠!", "This is why we type!"],
  ],
} satisfies Record<string, Line[]>;

export type Say = keyof typeof LINES;

// Lines for being hit and petted: each character takes it its own way.
// `up` has one line for each of the three ways to get up (c.m.v of the getup motion in motions.ts), in that order.
const HIT_ANIMALS = {
  duck: {
    hit: [
      ["안 아픈데요? 꽥!", "Didn't hurt. Quack!"],
      ["에이, 간지러운 수준이죠.", "Pfft, that just tickled."],
      ["뭐 지나갔어요?", "Did something touch me?"],
      ["깃털 하나 안 빠졌거든요?", "Not one feather lost!"],
      ["그 정도론 끄떡없어요.", "I can take way more."],
    ],
    crit: [
      ["꽤애액!! 이건 반칙!", "QUAAACK! No fair!"],
      ["아야야! 아, 안 아파요!", "Ow ow! I mean, no ow!"],
      ["나 날았어요?! 꽥!", "Did I just fly?! Quack!"],
      ["부리 돌아갔잖아요!", "You bent my beak!"],
    ],
    combo: [
      ["아 진짜! 그만하라니까요!", "Seriously! Cut it out!"],
      ["꽥꽥꽥! 화낼 거예요!", "Quack quack! I'm mad now!"],
      ["한 대만 더 해 봐요, 흥!", "Try that once more. Hmph!"],
      ["오리 화나면 무서워요!", "An angry duck is scary!"],
    ],
    ko: [
      ["꽥… 이건 낮잠이에요…", "Quack… just a nap…"],
      ["진 거 아니에요… 꽥…", "I didn't lose… quack…"],
      ["눈앞에 오리가 셋…", "I see three ducks…"],
    ],
    up: [
      ["하나도 안 아팠거든요?", "That didn't hurt one bit!"],
      ["일부러 누운 거라니까요, 꽥.", "I lay down on purpose. Quack."],
      ["봤죠? 멀쩡하다니까요!", "See? Totally fine!"],
    ],
    // Lying knocked out and poked: it cannot do more than groan.
    groan: [
      ["으윽… 꽥…", "Ugh… quack…"],
      ["아야… 낮잠 중이에요…", "Ow… napping here…"],
      ["쿡쿡 찌르지 마요…", "Quit poking me…"],
    ],
    typing: [
      ["일하는 중이잖아요, 꽥!", "I'm working here, quack!"],
      ["우, 우는 거 아니에요…", "I'm n-not crying…"],
      ["그만 콩콩해요, 오타 나요!", "Stop, I'll make typos!"],
      ["눈에 땀 난 거예요, 흑.", "It's eye sweat. Sniff."],
    ],
    kotype: [
      ["나 키보드 안 친다~ 꽥!", "I'm not typing~ Quack!"],
      ["파업이에요, 파업!", "I'm on strike!"],
      ["사과하기 전엔 안 쳐요.", "No apology, no typing."],
      ["흥! 혼자 치세요.", "Hmph! Type it yourself."],
    ],
    dodge: [
      ["메롱, 빗나갔지롱!", "Ha! Missed me!"],
      ["느려요, 느려. 꽥!", "Too slow. Quack!"],
      ["이게 바로 오리 스텝!", "Behold, the duck step!"],
    ],
    // Petted after a beating: all is forgiven.
    makeup: [
      ["흠흠, 이번만 봐줄게요.", "Ahem. I'll let it slide."],
      ["거기 좋네… 아, 아니!", "Right there… I mean, no!"],
      ["사과는 받아 줄게요, 꽥.", "Apology accepted. Quack."],
    ],
    // Petting with the petting hand: the first time, a long go, and any other.
    pet: [
      ["으쓱, 기분 좋네요. 꽥.", "Mm, that feels nice. Quack."],
      ["머리는 살살요, 꽥!", "Gently on the head, quack!"],
      ["깃털이 보송해졌어요.", "My feathers are all fluffy."],
      ["더 해도 돼요… 아니, 됐어요!", "More is fine… I mean, no!"],
    ],
    petfirst: [
      ["어, 이건 뭐예요? 따뜻해요.", "Oh, what's this? It's warm."],
      ["손이다! 쓰담쓰담이다 꽥!", "A hand! Petting time, quack!"],
      ["이런 건 처음 받아 봐요.", "Nobody's done this before."],
    ],
    petlong: [
      ["계속 해 줘요… 졸려요…", "Keep going… so sleepy…"],
      ["이러다 녹아내리겠어요, 꽥.", "I'm melting. Quack."],
      ["세상에서 제일 좋은 손이에요.", "Best hand in the world."],
    ],
    petcheek: [
      ["볼은 비비는 거 아니에요, 꽥!", "No cheek rubbing, quack!"],
      ["볼이 말랑해졌어요, 꽥.", "My cheek's gone squishy."],
      ["손이 따뜻해서 좋아요.", "Your hand is so warm."],
    ],
    petbelly: [
      ["꽥! 간지러워요, 꽈악!", "Quack! That tickles!"],
      ["거긴 안 돼요! 푸하하!", "Not there! Hahaha!"],
      ["배는 반칙이에요, 꽥!", "The belly is a foul, quack!"],
    ],
    hint: [
      ["미안하면 손을 골라 쓰다듬어 보세요!", "Feeling sorry? Pick the hand and pet me!"],
      ["아래 하트 손으로 쓰다듬어 봐요.", "Try the heart hand below to pet me."],
      ["콩콩만 하면 서운해요, 꽥…", "All hits and no pats? Quack…"],
    ],
  },
  dog: {
    hit: [
      ["또 해요? 또?", "Again? Again?"],
      ["놀아주는 거예요? 멍!", "Are we playing? Woof!"],
      ["헤헤, 저 잡아 봐요!", "Hehe, catch me!"],
      ["신난다, 멍멍!", "So fun, woof woof!"],
      ["한 번 더요, 한 번 더!", "One more, one more!"],
    ],
    crit: [
      ["깨갱! 너무 세요…", "Yipe! Too hard…"],
      ["멍?! 하늘을 날았어요…", "Woof?! I flew…"],
      ["그건 좀 아팠어요…", "That one really hurt…"],
      ["저 뭐 잘못했어요?", "Did I do something wrong?"],
    ],
    combo: [
      ["이제 안 재밌어요, 힝…", "Not fun anymore…"],
      ["살살 놀아요, 멍…", "Play gently, woof…"],
      ["어지러워요오…", "I'm so dizzy…"],
      ["저 미워하는 거 아니죠?", "You still like me, right?"],
    ],
    ko: [
      ["멍… 별이 보여요…", "Woof… I see stars…"],
      ["오늘 산책은 취소…", "No walk today…"],
      ["깨꼬닥…", "Bleh…"],
    ],
    up: [
      ["다시 놀아요!", "Let's play again!"],
      ["놀아줘요, 놀아줘요!", "Play with me, play with me!"],
      ["멍! 안 삐졌어요!", "Woof! Not upset!"],
    ],
    // Lying knocked out and poked: it cannot do more than groan.
    groan: [
      ["으윽… 멍…", "Ugh… woof…"],
      ["낑… 아파요…", "Whimper… that hurts…"],
      ["눈 감고 쉬는 거예요…", "I'm only resting my eyes…"],
    ],
    typing: [
      ["흑, 치고 있잖아요…", "Sniff, I'm typing…"],
      ["그만 콩콩해요, 열심히 할게요!", "Please stop, I'll work hard!"],
      ["울면서도 칠 수 있어요…", "I can type while crying…"],
      ["콩콩하면 오타 나요, 힝.", "Hits make typos. Whine."],
    ],
    kotype: [
      ["흑흑… 그래도 칠게요…", "Sob… I'll still type…"],
      ["누워서도 일할게요, 멍…", "Working lying down…"],
      ["훌쩍… 세고는 있어요.", "Sniffle… still counting."],
      ["한 발로라도 칠게요…", "One paw will do…"],
    ],
    dodge: [
      ["헤헤, 이쪽이에요!", "Hehe, over here!"],
      ["잡기 놀이다, 멍!", "Tag! Woof!"],
      ["빙글! 못 맞혔죠?", "Spin! Missed, huh?"],
    ],
    // Petted after a beating: all is forgiven.
    makeup: [
      ["헤헤, 다 풀렸어요!", "Hehe, all forgiven!"],
      ["거기요 거기! 멍!", "Yes, right there! Woof!"],
      ["꼬리가 안 멈춰요!", "My tail won't stop!"],
    ],
    // Petting with the petting hand: the first time, a long go, and any other.
    pet: [
      ["머리 쓰담 최고예요, 멍!", "Head pats are the best, woof!"],
      ["귀 뒤도요, 귀 뒤!", "Behind the ears too!"],
      ["꼬리가 신나서 난리예요!", "My tail is going wild!"],
      ["더요, 더!", "More, more!"],
    ],
    petfirst: [
      ["와, 쓰다듬어 주는 거예요?", "Wow, are you petting me?"],
      ["처음이에요! 심장이 쿵쿵!", "A first! My heart's pounding!"],
      ["손이 따뜻해요, 멍!", "Your hand is warm, woof!"],
    ],
    petlong: [
      ["배도 만져 줄 거예요?", "Will you rub my belly too?"],
      ["계속 계속 계속요, 멍!", "Keep going, keep going!"],
      ["행복해서 눈이 감겨요…", "I'm so happy my eyes close…"],
    ],
    petcheek: [
      ["볼 비비는 거 좋아요, 멍!", "I love cheek rubs, woof!"],
      ["손에 얼굴 비빌래요, 멍멍.", "Rubbing my face on your hand."],
      ["킁킁, 손 냄새 좋아요.", "Sniff sniff, nice hand."],
    ],
    petbelly: [
      ["배 보여 줄게요! 쓱쓱, 멍!", "Belly rubs! Woof!"],
      ["벌러덩! 더 해 주세요!", "Flop! More, please!"],
      ["간지러워요! 하하, 멍!", "Tickles! Haha, woof!"],
    ],
    hint: [
      ["손을 골라 쓰다듬어 보세요, 멍!", "Pick the hand and pet me, woof!"],
      ["하트 손으로 쓰담쓰담해 줘요!", "Pet me with the heart hand!"],
      ["콩콩만 말고 쓰다듬어 줘요…", "Pats too, not just hits…"],
    ],
  },
  cat: {
    hit: [
      ["지금 쳤냥?", "Did you just hit me?"],
      ["…다 기억해 둔다냥.", "…I'll remember that."],
      ["손 치우라냥.", "Hands off. Meow."],
      ["집사가 감히냥?", "How dare you, human?"],
      ["흥, 하나도 안 놀랐다냥.", "Hmph. Not even startled."],
    ],
    crit: [
      ["캬아악!! 선 넘었다냥!", "HISSS! Too far!"],
      ["냐아아앙?!", "MEOWWW?!"],
      ["아홉 목숨 중 하나 썼다냥.", "There goes one of my nine."],
      ["털 다 헝클어졌다냥!", "You ruined my fur!"],
    ],
    combo: [
      ["그만하라고 했다냥!", "I said stop!"],
      ["발톱 꺼내기 전에 멈춰라냥.", "Stop before the claws come."],
      ["간식으로도 안 풀린다냥.", "Treats won't fix this."],
      ["빙빙 도는 건 너냥?", "Is it you that's spinning?"],
    ],
    ko: [
      ["냥… 잠깐 식빵 굽는 중…", "Just… loafing a bit…"],
      ["이건… 그냥 졸린 거다냥…", "Only… sleepy, that's all…"],
      ["분하다냥…", "How humiliating…"],
    ],
    up: [
      ["…기억해 둔다냥.", "…I'll remember this."],
      ["방심했을 뿐이다냥.", "I merely let my guard down."],
      ["2라운드다냥.", "Round two."],
    ],
    // Lying knocked out and poked: it cannot do more than groan.
    groan: [
      ["으윽… 냥…", "Ugh… meow…"],
      ["누운 고양이는 치는 거 아니다냥…", "Don't hit a cat that's down…"],
      ["…나중에 두고 보자냥.", "…You'll pay for this later."],
    ],
    typing: [
      ["일하는데 건드리지 마라냥!", "Don't touch me at work!"],
      ["눈에 털 들어간 거다냥.", "Just fur in my eye."],
      ["그만 콩콩해라냥, 치는 중이다!", "Stop it, I'm typing!"],
      ["훌쩍… 안 울었다냥.", "Sniff… not crying."],
    ],
    kotype: [
      ["들어와 봐라냥.", "Come at me."],
      ["가드 올렸다냥.", "My guard is up."],
      ["글러브 맛 좀 볼 테냥?", "Want a taste of these?"],
      ["타자는 나중이다냥.", "Typing can wait."],
    ],
    dodge: [
      ["느려 터졌다냥.", "Way too slow."],
      ["어딜 치냥?", "Where are you aiming?"],
      ["스치지도 않았다냥.", "Not even close."],
    ],
    // Only the cat blocks and strikes back.
    block: [
      ["막았다냥. 훗.", "Blocked. Heh."],
      ["어림없다냥.", "Not a chance."],
      ["가드는 완벽하다냥.", "My guard is perfect."],
    ],
    counter: [
      ["냥펀치다냥!", "Take this, cat punch!"],
      ["받은 건 갚는다냥!", "Right back at you!"],
      ["앞발 매운맛이다냥!", "Taste my paw!"],
    ],
    // Petted after a beating: all is forgiven.
    makeup: [
      ["…한 번만 봐준다냥.", "…Just this once."],
      ["골골… 따, 딱히 좋진 않다냥.", "Purr… n-not that I like it."],
      ["턱 밑도 해라냥.", "Under the chin too."],
    ],
    // Petting with the petting hand: the first time, a long go, and any other.
    pet: [
      ["…나쁘지 않다냥.", "…Not bad, meow."],
      ["거기 말고 이마다냥.", "Not there. The forehead."],
      ["골골… 아니, 안 골골거렸다냥.", "Purr… I did not purr."],
      ["귀 뒤를 긁어라냥.", "Scratch behind the ears."],
    ],
    petfirst: [
      ["…감히 머리를 만지다니냥.", "…You dare touch my head?"],
      ["흠, 손은 따뜻하구나냥.", "Hm, your hand is warm."],
      ["처음 허락해 주는 거다냥.", "I'm allowing this. Once."],
    ],
    petlong: [
      ["이제 그만… 아니, 계속해라냥.", "Enough… no, keep going."],
      ["골골골골… 쉿, 비밀이다냥.", "Purrrr… shh, a secret."],
      ["눈이 스르륵 감긴다냥…", "My eyes are drifting shut…"],
    ],
    petcheek: [
      ["볼은 골골… 좋아요, 냥.", "Cheeks are purr-fect, meow."],
      ["얼굴 비빌게요, 냥.", "Rubbing my face on you."],
      ["거기, 거기가 좋아요… 골골.", "Right there… purr."],
    ],
    petbelly: [
      ["배는 위험해요, 냥!", "Belly is dangerous, meow!"],
      ["냥펀치 간다, 냥!", "Paw-punch incoming!"],
      ["거기 만지면 물어요… 안 물게요, 냥.", "Touch that and… okay, no biting."],
    ],
    hint: [
      ["…손을 골라 쓰다듬어도 된다냥.", "…You may pick the hand and pet me."],
      ["하트 손으로 달래 봐라냥.", "Try soothing me with the heart hand."],
      ["콩콩만 하냐냥. 쓰다듬기도 있다냥.", "Hitting only? There's petting too."],
    ],
  },
} satisfies Record<Animal, Record<string, Line[]>>;
// The photo keycap is no animal: it gets the animals' lines that have no cry or animal part in them.
const ANIMAL = /꽥|꽈|냥|멍|Quack|QUA|Meow|Woof|duck|오리|꼬리|수염|wag|whisker|집사|waddl|뒤뚱/i;
const plain = (lines: Line[]) => lines.filter((l) => !ANIMAL.test(l.join("|")));
const neutral = (by: Record<string, Record<string, Line[]>>) =>
  Object.fromEntries(
    Object.keys(by.cat)
      .map((k) => [k, plain(Object.values(by).flatMap((w) => w[k] ?? []))] as const)
      .filter(([, l]) => l.length),
  );
export const HIT_LINES = {
  ...HIT_ANIMALS,
  own: neutral(HIT_ANIMALS) as (typeof HIT_ANIMALS)["cat"],
};
export type HitSay = keyof (typeof HIT_ANIMALS)["cat"];

// The rage gauge: what each says on the way up, at the top and back again.
const RAGE_ANIMALS = {
  duck: {
    warm: [
      ["하나도 안 힘든데요?", "Me? Not tired at all."],
      ["땀 아니에요. 물기예요.", "Not sweat. I'm a duck."],
      ["이 정도는 몸풀기죠, 꽥.", "That was just a warm-up."],
    ],
    hot: [
      ["안 힘들다니까요!", "I SAID I'm fine!"],
      ["김 나는 건 기분 탓이에요.", "You're imagining the steam."],
      ["씩… 씩… 거뜬해요!", "Huff… puff… easy!"],
    ],
    boiling: [
      ["더는 못 참아요!", "I can't take it any more!"],
      ["삐이이! 물 끓어요!", "WHEEE! Kettle's boiling!"],
    ],
    boom: [
      ["꽤애애액!!", "QUAAACK!!"],
      ["꽥!! 결국 터졌어요!", "QUACK!! There I go!"],
    ],
    tired: [
      ["안 힘든… 데… 요…", "Not… tired… at all…"],
      ["꽥… 배터리가…", "Quack… battery…"],
    ],
    back: [
      ["봤죠? 멀쩡해요!", "See? Good as new!"],
      ["아무 일도 없었어요, 꽥.", "Nothing happened. Quack."],
      ["다시 갑시다!", "Back to it!"],
    ],
  },
  dog: {
    warm: [
      ["헥헥, 잘 따라가고 있죠?", "Pant, keeping up, right?"],
      ["더워도 재밌어요, 멍!", "Warm but fun! Woof!"],
      ["저 아직 쌩쌩해요!", "Still going strong!"],
    ],
    hot: [
      ["따, 따라갈게요, 멍!", "I-I'll keep up! Woof!"],
      ["헥헥헥… 같이 가요!", "Pant pant… wait for me!"],
      ["김이 나요… 좋은 건가요?", "I'm steaming… is that good?"],
    ],
    boiling: [
      ["더는 못 참아요!", "I can't take it any more!"],
      ["눈이 빙글빙글해요…", "Everything's spinning…"],
    ],
    boom: [
      ["미안해요오오!!", "SORRYYYY!!"],
      ["멍!! 터져서 미안해요!", "WOOF!! Sorry I popped!"],
    ],
    tired: [
      ["미안… 발이 안 움직여요…", "Sorry… my paws stopped…"],
      ["멍… 잠깐만 누울게요…", "Woof… lying down a sec…"],
    ],
    back: [
      ["다 나았어요! 또 해요!", "All better! Again!"],
      ["기다려 줘서 고마워요, 멍!", "Thanks for waiting! Woof!"],
      ["꼬리 다시 돌아요!", "Tail's wagging again!"],
    ],
  },
  cat: {
    warm: [
      ["…좀 덥다냥.", "…It's a bit warm."],
      ["꼬리가 그냥 움직인 거다냥.", "The tail moves on its own."],
      ["슬슬 적당히 하라냥.", "Time to ease off."],
    ],
    hot: [
      ["그만 좀 치라냥!", "Enough typing already!"],
      ["털이 서기 시작했다냥.", "My fur is standing up."],
      ["씩씩… 봐주고 있는 거다냥.", "Huff… I'm being patient."],
    ],
    boiling: [
      ["더는 못 참는다냥!", "I can't take it any more!"],
      ["크르르… 마지막 경고다냥.", "Grrr… last warning."],
    ],
    boom: [
      ["하아아악!!", "HISSSSS!!"],
      ["캬악!! 경고했다냥!", "HSSS!! I warned you!"],
    ],
    tired: [
      ["…오늘 영업 끝이다냥.", "…Closed for the day."],
      ["손가락 하나 못 든다냥…", "Can't lift a toe…"],
    ],
    back: [
      ["흥, 낮잠 좀 잔 거다냥.", "Hmph. Just a catnap."],
      ["이번만 다시 해 준다냥.", "One more time, for you."],
      ["털 다 골랐다냥.", "Fur's in order again."],
    ],
  },
} satisfies Record<Animal, Record<string, Line[]>>;
export const RAGE_LINES = { ...RAGE_ANIMALS, own: neutral(RAGE_ANIMALS) as (typeof RAGE_ANIMALS)["cat"] };
export type RageSay = keyof (typeof RAGE_ANIMALS)["cat"];

// Nearly full and still typing; and stopped just short of it.
export const BRINK_LINES: Record<"brink" | "phew", Line[]> = {
  brink: [
    ["어… 어어…?", "Uh… uh-oh…?"],
    ["나 진짜 터진다?", "I'm really gonna blow!"],
    ["잠깐, 잠깐만요!", "Wait, wait, wait!"],
    ["뭔가… 올라와요…!", "Something's… coming up…!"],
    ["지금 멈추면 살 수 있어요!", "Stop now and I might live!"],
    ["한 타만 더 치면… 몰라요!", "One more key and… who knows!"],
  ],
  phew: [
    ["휴… 살았다.", "Phew… that was close."],
    ["방금 진짜 위험했어.", "That was really close."],
    ["휴, 터질 뻔했네.", "Phew, I nearly popped."],
    ["휴우… 숨 좀 돌릴게요.", "Whew… let me breathe."],
    ["멈춰 줘서 고마워요. 휴.", "Thanks for stopping. Phew."],
    ["휴… 아직 안 터졌다!", "Phew… still in one piece!"],
  ],
};

// While resting: what a key or a blow gets.
export const REST_LINES = {
  keys: [
    ["회복 중이에요.", "Recovering…"],
    ["조금만 기다려 봐요.", "Give me a moment."],
    ["지금은 손만 까딱할게요.", "Just a finger for now."],
    ["아직이에요, 아직!", "Not yet, not yet!"],
    ["일단 좀 뻗을게요.", "Flat out for a bit."],
    ["10초만 뻗어 있을게요.", "Ten seconds, please."],
    ["타수는 잘 세고 있어요.", "I'm still counting your keys."],
    ["손목도 같이 쉬어요.", "Rest your wrists too."],
    ["물 한 잔 어때요?", "How about some water?"],
    ["기지개 한 번 켜요.", "Have a good stretch."],
    ["곧 돌아올게요!", "Back soon!"],
    ["재촉하면 더 아파요.", "Rushing makes it worse."],
    ["충전 중… 삐빅.", "Charging… beep."],
    ["눈 좀 감았다 떠요.", "Close your eyes a bit."],
  ],
  patient: [
    ["환자를 콩콩해요?!", "Hitting a patient?!"],
    ["누워 있는데 반칙이에요!", "No hits while I'm down!"],
    ["아픈 애한테 너무해요!", "I'm hurt already!"],
    ["지금은 휴전이에요!", "Truce! Truce!"],
    ["그 손 내려놓으세요!", "Put that hand down!"],
    ["병문안은 빈손으로요!", "Visitors, no weapons!"],
    ["쓰다듬는 건 받아요.", "Pats are welcome, though."],
  ],
} satisfies Record<string, Line[]>;

// The doctor's visit: the old goat, then the patient answers in its own way.
const VISIT_ANIMALS = {
  greet: [
    ["에헴, 또 왔구먼… 메에", "Ahem, you again… meeeh."],
    ["어디 보세… 자네구먼, 메에.", "Let's see… ah, you. Meeh."],
    ["앉게나. 천천히, 천천히… 메에", "Sit. Slowly, slowly… meeh."],
  ],
  consult: [
    ["오늘 {keys} 타? 무리했구먼.", "{keys} keys today? Too much."],
    ["차트를 보니 {keys} 타라… 허허.", "Chart says {keys} keys. Hoo."],
    ["{keys} 타라니, 젊구먼그래.", "{keys} keys? Ah, youth."],
  ],
  advice: [
    ["처방은 휴식일세. 메에.", "I prescribe rest. Meeh."],
    ["물 마시고 손목 돌리게나.", "Drink water, roll your wrists."],
    ["또 오지는 말게… 또 올 테지만.", "Don't come back… you will."],
  ],
  duck: [
    ["하나도 안 아픈데요?", "Doesn't hurt a bit."],
    ["주사는 안 맞을 거예요, 꽥!", "No needles! Quack!"],
  ],
  dog: [
    ["선생님, 죄송해요… 멍", "Sorry, doctor… woof."],
    ["약 먹으면 또 놀아도 돼요?", "Can I play after the pill?"],
  ],
  cat: [
    ["진료비는 집사가 낸다냥.", "My human pays the bill."],
    ["수염 만지지 마라냥.", "Hands off the whiskers."],
  ],
} satisfies Record<string, Line[]>;

export const VISIT_LINES = {
  ...VISIT_ANIMALS,
  own: plain([...VISIT_ANIMALS.duck, ...VISIT_ANIMALS.dog, ...VISIT_ANIMALS.cat]),
};

type Animal = "duck" | "dog" | "cat";
export interface Day {
  hour: number;
  weekday: number; // 0 is Sunday
  keys: number;
  clicks: number;
  metres: number;
  wheel: number;
  top?: string; // code of the most pressed key
  minutes: number; // at the computer without a real break
  rate: number; // keys per second
  character: Animal | "own"; // own: the photo keycap
}

// Every mark it can have: it lies there until the button revives it.
export const FALLEN_LINES = {
  asks: [
    ["꼴까닥… 부활시켜 줘요.", "Keeled over… revive me."],
    ["영혼 나갔어요… 부활 버튼!", "Soul's out… hit revive!"],
    ["반창고가 꽉 찼어요…", "No room for plasters…"],
  ],
} satisfies Record<string, Line[]>;

// All marks off: by the kit, by the doctor or by a revival.
export const HEAL_LINES = {
  done: [
    ["상처가 다 나았어요!", "My marks are all better!"],
    ["말끔해졌어요!", "Good as new!"],
    ["이제 안 아파요!", "It doesn't hurt anymore!"],
  ],
  // A mark stroked off.
  stroke: [
    ["하아~ 편안해", "Ahh~ so comfy"],
    ["쓰담쓰담이 약이네", "Pats are good medicine"],
    ["덕분에 하나 나았어", "One less ouch, thanks to you"],
  ],
  // The swollen hands off the ice.
  ice: [
    ["시원하다~", "So cool~"],
    ["손이 가벼워졌어!", "My hands feel light!"],
    ["후~ 살았다", "Phew~ saved"],
    ["얼음 최고!", "Ice rocks!"],
  ],
} satisfies Record<string, Line[]>;

// Said among the ordinary lines while the hands are swollen: steps 1 and 2 are only sore, 3 and 4 are puffed up.
export const SWOLLEN_LINES = {
  sore: [
    ["손이 좀 뻐근해요.", "My hands feel a bit stiff."],
    ["손끝이 얼얼해요~", "My fingertips are tingly~"],
    ["손이 살짝 통통해졌어요.", "My hands got a little chubby."],
    ["손가락이 욱신욱신해요.", "My fingers are a bit achy."],
    ["손 좀 주물러 줄래요?", "Could you rub my hands?"],
    ["내 손, 원래 이랬나?", "Were my hands always like this?"],
    ["손이 말랑말랑 부었어요.", "Soft and puffy little hands."],
    ["잠깐 손 좀 털게요. 탈탈!", "Let me shake them out. Flap flap!"],
    ["손가락이 굼떠졌어요.", "My fingers got a bit slow."],
    ["손이 찌릿, 얼얼~", "Tingle, tingle, my hands~"],
    ["조금 쉬면 가라앉을 거예요.", "A little rest will calm them."],
    ["손도 쉬는 시간이 필요해요.", "Hands need a break too."],
  ],
  puffy: [
    ["손이 퉁퉁 부었어요!", "My hands are all puffed up!"],
    ["얼음찜질 해 주세요~", "Ice pack, please~"],
    ["손이 찐빵이 됐어요.", "My hands turned into buns."],
    ["주먹이 안 쥐어져요!", "I can't make a fist!"],
    ["장갑이 안 들어갈 것 같아요.", "No glove would fit these."],
    ["손만 두 배가 됐어요!", "My hands doubled in size!"],
    ["얼음물에 퐁당 하고 싶어요.", "I want to plop them in ice."],
    ["빵빵한 내 손 좀 봐요.", "Look at my balloon hands."],
    ["손가락이 소시지 같아요.", "My fingers look like sausages."],
    ["얼음! 얼음이 필요해요!", "Ice! I need ice!"],
    ["이 손으론 가위바위보도 못 해요.", "No rock-paper-scissors today."],
    ["퉁퉁 손이라 좀 무거워요.", "These puffy hands are heavy."],
  ],
} satisfies Record<string, Line[]>;
const SWOLLEN_SHARE = 0.4;
/** Which swollen lines take this turn, if any: `roll` is a number in [0, 1). */
export const swollen = (level: number, roll: number) =>
  level && roll < SWOLLEN_SHARE ? (level < 3 ? "sore" : "puffy") : undefined;

const partOfDay = (h: number): Say =>
  h < 5 || h >= 23 ? "night" : h < 11 ? "morning" : h < 14 ? "lunch" : h < 18 ? "afternoon" : "evening";
const TOP: Record<string, Say> = { Backspace: "backspace", Space: "space", Enter: "enter" };

/** Kinds of line that suit a greeting now. */
export function greetings({ hour, weekday }: Pick<Day, "hour" | "weekday">): Say[] {
  const day: Say[] = weekday === 1 ? ["monday"] : weekday === 5 ? ["friday"] : weekday % 6 === 0 ? ["weekend"] : [];
  return ["start", partOfDay(hour), ...day];
}

/** Kinds of line that are true while typing now. A rush leaves no time for small talk. */
export function occasions(d: Day): Say[] {
  if (d.rate >= 9) return ["rush"];
  const says: Say[] = ["chat", ...(d.character === "own" ? [] : [d.character]), ...greetings(d).slice(1)];
  if (d.rate >= 4) says.push("fast");
  if (d.minutes >= 50) says.push("long");
  if (d.keys >= 30_000) says.push("many");
  if (d.clicks >= 1000) says.push("clicks");
  if (d.metres >= 1000) says.push("far");
  if (d.wheel >= 500) says.push("wheel");
  if (d.top && TOP[d.top]) says.push(TOP[d.top]);
  return says;
}
