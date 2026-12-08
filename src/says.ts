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
    ["백스페이스가 인기 많네요.", "Backspace is popular today."],
    ["고칠수록 좋아지는 거예요.", "Every fix makes it better."],
  ],
  space: [
    ["스페이스바가 열일 중이에요.", "The space bar is working hard."],
    ["띄어쓰기 실력이 대단해요!", "What beautiful spacing!"],
    ["엄지손가락, 오늘도 수고해요.", "Nice work, thumbs."],
  ],
  enter: [
    ["엔터! 탁! 시원하네요.", "Enter! So satisfying."],
    ["엔터 치는 손맛, 알죠?", "Nothing beats hitting Enter."],
    ["결정이 빠른 편이군요?", "Quick decisions, huh?"],
  ],
  duck: [
    ["꽥! 오늘은 제가 셀게요.", "Quack! I'll do the counting."],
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
  poke: [
    ["앗, 간지러워요!", "Hey, that tickles!"],
    ["말랑말랑하죠?", "Squishy, right?"],
    ["불렀어요?", "Did you call me?"],
    ["한 번 더 눌러도 돼요.", "You can do that again."],
    ["저 말고 키보드를 눌러요!", "Press the keys, not me!"],
    ["으앗, 깜짝이야!", "Eek, you scared me!"],
    ["헤헤, 심심했어요?", "Hehe, bored?"],
    ["볼 말고 배를 눌러 주세요.", "Belly, please, not the cheeks."],
  ],
  stopped: [
    ["쉬는 중이에요. 재개를 눌러 주세요.", "Taking a break. Hit Resume when ready."],
    ["지금은 안 세고 있어요.", "I'm not counting right now."],
    ["푹 쉬고 다시 만나요.", "Rest well. See you soon."],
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
  character: "duck" | "dog" | "cat";
}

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
  const says: Say[] = ["chat", d.character, ...greetings(d).slice(1)];
  if (d.rate >= 4) says.push("fast");
  if (d.minutes >= 50) says.push("long");
  if (d.keys >= 30_000) says.push("many");
  if (d.clicks >= 1000) says.push("clicks");
  if (d.metres >= 1000) says.push("far");
  if (d.wheel >= 500) says.push("wheel");
  if (d.top && TOP[d.top]) says.push(TOP[d.top]);
  return says;
}
