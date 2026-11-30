# Speaking Piano 🎹🗣️

텍스트를 입력하면 TTS 음성을 만든 뒤, 그 음성의 스펙트럼을 피아노 건반 타건으로 재현해
"말하는 피아노" 소리를 만듭니다.

## 설치
```bash
pip install numpy scipy mido gTTS      # gTTS: 온라인 TTS (한국어 품질 좋음)
# ffmpeg 필수, espeak-ng 선택(오프라인 TTS)
#   macOS:  brew install ffmpeg espeak-ng
#   Ubuntu: sudo apt install ffmpeg espeak-ng
```

## 사용법
```bash
python speaking_piano.py "안녕하세요. 저는 말하는 피아노입니다." -o hello
python speaking_piano.py "Hello, I am a talking piano." --lang en -o hello_en
python speaking_piano.py --audio my_voice.m4a -o me          # 내 목소리 녹음으로
python speaking_piano.py "안녕" --soundfont piano.sf2 -o hi   # 실제 피아노 음색 (fluidsynth)
```
출력: `*_voice.wav`(원본 음성), `*_piano.wav`(피아노), `*.mid`(MIDI — DAW나 피아노 VST로 열면 더 실감남)

## 잘 들리게 하는 팁
| 옵션 | 기본 | 설명 |
|---|---|---|
| `--fps` | 16 | 초당 타건 횟수. 20~25면 더 또렷, 8~12면 더 "피아노"스러움 |
| `--notes` | 14 | 프레임당 동시 타건 수. 많을수록 또렷하지만 지저분 |
| `--preemph` | 4 | 고음 강조. 자음이 안 들리면 올리기 |
| `--floor` | -38 | 작은 소리 컷(dB). 낮출수록 음이 많아짐 |
| `--rate` | 130 | espeak 말 속도. 천천히 말할수록 알아듣기 쉬움 |

- 영상 속처럼 **자막을 같이 보여주면** 훨씬 잘 들립니다 (뇌가 기대하는 말로 들림).
- 기계식 피아노도 이 방식(짧은 프레임마다 여러 건반 동시 타건)으로 말을 합니다.

## 원리
1. 음성을 초당 `fps`개 프레임으로 나눠 STFT (저음 4096 / 고음 1024 창 혼합)
2. 88건반 대역으로 에너지 집계
3. 각 피아노 음의 배음 분포를 고려해 NNLS로 "어떤 건반을 얼마나 세게" 역산
4. 상위 N개 건반을 velocity로 타건 → MIDI / 합성 피아노 WAV

## 웹 버전 (`index.html`)
브라우저에서 바로 실행됩니다. 설치 필요 없음.
- 위: 음표가 떨어지는 화면 / 가운데: 피아노 건반 / 아래: 문장 입력 + 재생
- 브라우저 TTS는 녹음이 안 되기 때문에, 한글을 자모 → 음소(연음·비음화·경음화 등 규칙 적용) →
  포먼트(입 모양 공명) 모델로 바꿔 스펙트럼을 직접 계산한 뒤 피아노 건반으로 역산합니다.
