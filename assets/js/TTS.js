function TTS() {
    this.isSupported = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

    this.preparedUtterances = [];
    this.currentIndex = 0;

    //중단(stopTTS) 직후 브라우저가 잔여 onend를 발생시켜 다음 절로 넘어가는 것을 막는 토큰
    let playToken = 0;

    //getVoices()는 호출할 때마다 배열을 새로 만들고, 브라우저에 따라 처음엔 빈 배열이었다가
    //voiceschanged 이후에 채워진다. 절마다 조회하면 한 장(최대 176절)에 176번이 되므로
    //한 번 찾아서 캐시하고, 목록이 아직 안 왔을 때만 다시 시도한다.
    let koVoice = null;
    let voiceResolved = false;

    const resolveVoice = () => {
        const voices = window.speechSynthesis.getVoices();

        if (!voices.length) return;   //아직 목록이 준비되지 않음

        koVoice = voices.find(v => v.lang === 'ko-KR' && v.name === '유나') || null;
        voiceResolved = true;
    }

    this.createSpeechUtterance = (index, text) => {
        if (!this.isSupported) return;

        // utterance.text = `${index}!, ${text}`;  // 텍스트 음성으로 추가
        const utterance = new SpeechSynthesisUtterance(`${text},`);  // 숫자 뺏음

        utterance.lang = 'ko-KR';  // 한국어 설정
        utterance.rate = 1;  // 속도 설정 (1은 기본 속도)
        utterance.pitch = 1; // 음높이 설정
        utterance.volume = 1; // 볼륨 설정 (0~1)

        if (!voiceResolved) resolveVoice();

        //'유나'가 없으면 voice를 지정하지 않고 lang만 보고 브라우저가 고르게 둔다
        if (koVoice) utterance.voice = koVoice;

        return utterance;
    }

    //장을 열 때 SpeechSynthesisUtterance를 전부 만들지 않고 텍스트만 저장해 두었다가
    //실제 재생 시점에 한 절씩 생성한다(시편 119편 등에서 초기 메모리/생성 비용 절감)
    this.addVerse = (index, text) => {
        if (!this.isSupported) return;
        this.preparedUtterances.push({ index, text });
    }

    this.stopTTS = () => {
        if (!this.isSupported) return;
        playToken++;
        window.speechSynthesis.cancel();
    }

    this.pushArray = (data) => {
        if (!this.isSupported) return;
        this.preparedUtterances.push(data);
    }

    this.initData = () => {
        if (!this.isSupported) return;

        playToken++;
        this.preparedUtterances = [];
        this.currentIndex = 0;
    }

    //목록이 늦게 채워지는 브라우저에서 첫 재생 전에 미리 잡아둔다
    if (this.isSupported) {
        resolveVoice();
        window.speechSynthesis.addEventListener('voiceschanged', resolveVoice);
    }

    this.playTTS = (cb1, cb2) => {
        if (!this.isSupported) return;

        if (this.currentIndex >= this.preparedUtterances.length) {
            if (typeof cb1 === 'function') cb1();
            return;
        }

        const token = ++playToken;
        const item = this.preparedUtterances[this.currentIndex];
        const utterance = item instanceof SpeechSynthesisUtterance
            ? item
            : this.createSpeechUtterance(item.index, item.text);

        if (typeof cb2 === 'function') cb2(utterance);

        utterance.onend = () => {
            if (token !== playToken) return;
            this.currentIndex++;
            this.playTTS(cb1, cb2); // 다음 문장 재생
        };

        utterance.onerror = () => {
            if (token !== playToken) return;
            playToken++;
            if (typeof cb1 === 'function') cb1();
        };

        window.speechSynthesis.speak(utterance);
    }
}