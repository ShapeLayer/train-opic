import type { Question } from '../questions/questions.ts'

export const playlist = 'https://www.youtube.com/playlist?list=PL9Ieg7fw1BJKHSwaXdmAiRYj5uArfbrkw'

// Original exercises inspired by the lectures. Keep these separate from grading criteria.
const cues: Record<string, string> = {
  묘사: '가장 눈에 띄는 특징 하나를 골라 보세요. 그 특징이 잘 드러나는 순간을 친구에게 설명하듯 말해 보세요.',
  일상: '평소에 하는 일 중 하나를 고르세요. 언제 하는지, 그때 왜 그렇게 하는지 이어 말해 보세요.',
  비교: '가장 큰 차이부터 말해 보세요. 과거와 현재를 묻는다면 지금 모습에서 출발해 예전과 비교하고, 달라진 일상으로 마무리해 보세요.',
  경험: '가장 기억에 남는 순간부터 말해 보세요. 그 전후에 무슨 일이 있었는지 듣는 사람이 따라갈 수 있게 이어 보세요.',
  롤플레이: '상대에게 연락한 이유를 짧게 밝혀 보세요. 질문에서 요구한 조건을 빠짐없이 챙기면서 실제 상대에게 말하듯 이어 가세요.',
  의견: '내 생각을 한 문장으로 말해 보세요. 그 판단을 내린 이유가 잘 드러나는 사례 하나를 붙여 보세요.',
}

const alternatives: Record<string, string> = {
  '집/묘사': 'My favorite room is the living room. My apartment is small, but the west-facing windows let in so much light. After work, I sit in my orange chair and watch the sun go down. That’s when I really feel at home.',
  '집/일상': 'What I love about Saturdays is that I can take my time. I sleep in, and around ten I make coffee. I listen to a podcast while I clean, and then I’ve got the whole afternoon to read.',
  '집/비교': 'I have a lot less space now. Growing up, I had a yard where my brother and I could play until dinner. I miss that yard, but living in a small apartment downtown has its perks. I can walk to work in ten minutes.',
  '집/경험': 'I had a leak under my sink once. I spotted a puddle one evening, so I shut off the water and called my landlord. The next morning he sent a plumber over. One pipe was loose, and it took him about a minute to fix it.',
  '공원/롤플레이': 'Hey, I’m calling about our picnic. Which park entrance should we meet at? Oh, I know that one. What time should I be there? And should I bring a blanket?',
  '인터넷/의견': 'I’d put phones away at lunch but let kids use them during short breaks. Lunch is a chance to sit down and talk face to face. But between classes, a student might need to text a parent about a ride home.',
  '자기소개/묘사': 'Hi, I’m Jina. I work at a small bookstore in Seoul. Lately I’ve been making a photo album of my neighborhood. I love old buildings, so when I’m off work, I go out and take pictures of them.',
}

export function practiceFor({ topic, type }: Pick<Question, 'topic' | 'type'>) {
  const cue = topic === '자기소개'
    ? '요즘 푹 빠진 일을 하나 떠올리고 최근에 직접 해 본 일로 이어 보세요.'
    : cues[type]
  return { cue, alternative: alternatives[topic + '/' + type] }
}
