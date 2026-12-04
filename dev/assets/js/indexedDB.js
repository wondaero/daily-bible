//같은 DB(이름+버전)를 여러 테이블 래퍼가 각자 open하지 않도록 연결 Promise를 공유한다
const sharedDBConnections = new Map();

function IndexedDB(param) {
    let db;

    const queryObj = {
        c: function ({ responseContext, opt, store }) {
            //insert(u로 대체한듯...)
        },
        r: function ({ responseContext, opt, store }) {
            const value = responseContext.data;

            if (Array.isArray(value)) {
                const results = [];

                value.forEach(id => {
                    const cmdRequest = store.get(id); // 각 ID마다 직접 조회
                    cmdRequest.onsuccess = function () {
                        if (cmdRequest.result !== undefined && cmdRequest.result !== null) {
                            results.push(cmdRequest.result);
                        }
                    };
                });
                responseContext.data = results; // 참조값 전달

                return;
            }

            if (opt && opt.count === true) {
                const cmdRequest = store.count();
                cmdRequest.onsuccess = () => {
                    responseContext.data = cmdRequest.result;
                };
                return;
            }

            if (opt && opt.all === true) {
                //커서로 한 건씩 왕복하는 대신 네이티브 getAll()로 한 번에 가져온다
                const cmdRequest = store.getAll();
                cmdRequest.onsuccess = () => {
                    responseContext.data = cmdRequest.result;
                };
                return;
            }

            if (value !== undefined && value !== null) {  //단순 조회
                const cmdRequest = store.get(value);

                cmdRequest.onsuccess = function () {
                    responseContext.data = cmdRequest.result;
                };
                return;
            }

            if (value === undefined && opt && opt.like) {
                const prefix = opt.like;
                const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
                const cmdRequest = store.getAll(range);

                cmdRequest.onsuccess = () => {
                    responseContext.data = cmdRequest.result;
                };
                return;
            }
        },
        u: function ({ responseContext, opt, store }) {
            const value = responseContext.data;

            if (!value || !value[param.key]) return;

            let data;

            const cmdRequest = store.get(value[param.key]);

            cmdRequest.onsuccess = function () {
                data = cmdRequest.result;
                const isUpsert = opt && opt.upsert === true;

                if (!data && !isUpsert) {
                    console.log(`ID ${value[param.key]} 데이터가 없고, 등록(upsert) 옵션도 꺼져 있어 저장하지 않습니다.`);
                    return;
                }

                const updatedRecord = { ...data, ...value };
                store.put(updatedRecord);

                responseContext.data = value[param.key];
            };

        },
        d: function ({ responseContext, store }) {
            const value = responseContext.data;

            if (value === undefined || value === null) return;

            store.delete(value);
        },
        i: function ({ store }) {
            store.clear();  // 이게 전체 데이터 삭제
        },
        m: function ({ responseContext, opt, store }) {
            const value = responseContext.data;

            if (!value || !value.length) return;

            if (opt && opt.overwrite === true) {
                value.forEach(item => {
                    store.put(item);
                });
                return; // 👈 작업 예약 완료 후 즉시 탈출
            }

            //기본값이 true
            const isUpsert = opt && opt.upsert === false ? false : true;

            value.forEach(item => {
                const getRequest = store.get(item[param.key]);

                getRequest.onsuccess = () => {
                    const data = getRequest.result;

                    if (!data && !isUpsert) {
                        console.log(`ID ${item[param.key]} 데이터가 없고, 등록(upsert) 옵션도 꺼져 있어 저장하지 않습니다.`);
                        return;
                    }

                    const updateRecord = { ...data, ...item };
                    store.put(updateRecord);
                }
            })
        },
    };

    const connKey = `${param.dbNm}_${param.dbVersion}`;
    let openPromise = sharedDBConnections.get(connKey);

    if (!openPromise) {
        openPromise = new Promise(resolve => {
            // IndexedDB 연결 열기
            const openDB = indexedDB.open(param.dbNm, param.dbVersion);

            // 데이터베이스가 처음 생성될 때 호출 (스키마 설정)
            openDB.onupgradeneeded = function (event) {
                if (typeof window !== 'undefined') {
                    window.__dbUpgradedFromVersion = event.oldVersion;
                }
                const tempDB = event.target.result;

                //테이블 추가시 여기에 조건 추가 할것(나중에 자동화할 예정)
                // Object Store 생성
                if (!tempDB.objectStoreNames.contains('MyDailyBible')) {
                    tempDB.createObjectStore('MyDailyBible', { keyPath: param.key }); // id를 키로 사용
                }
                if (!tempDB.objectStoreNames.contains('BibleVerses')) {
                    tempDB.createObjectStore('BibleVerses', { keyPath: param.key }); // id를 키로 사용
                }
                //indexedDB 업데이트 사항들 적용
                migrate(event, param);

            };

            openDB.onsuccess = function (event) {
                const openedDB = event.target.result;
                openedDB.onversionchange = () => {
                    openedDB.close();
                    sharedDBConnections.delete(connKey);
                };
                resolve(openedDB);
            };
            openDB.onerror = function (event) {
                console.error('DB 연결 실패', event.target.error);
                sharedDBConnections.delete(connKey);
                resolve(undefined);
            };
        });

        sharedDBConnections.set(connKey, openPromise);
    }

    //DB 연결이 끝나야 query가 동작하도록 보장(연결 실패 시에도 resolve, db는 undefined)
    this.ready = openPromise.then(openedDB => {
        db = openedDB;
        return db;
    });

    this.query = (cmd, value, opt) => {
        const cmds = 'crud-mi'; //- 하이픈은 안씀, b는 backup, o는 overwrite, m은 multiUpdate, i는 initData

        if (cmd.length !== 1 || cmd === '-' || cmds.indexOf(cmd) < 0) return;

        //DB 연결 완료 후 실행(트랜잭션은 반드시 이 시점 이후에 생성)
        this.ready.then(() => this.queryNow(cmd, value, opt));
    }

    this.queryNow = (cmd, value, opt) => {
        if (!db) {
            console.error('DB가 연결되지 않아 쿼리를 실행할 수 없습니다.');
            if (opt && typeof opt.error === 'function') opt.error(new Error('DB not connected'));
            return;
        }

        const isRead = cmd === 'r';
        const transaction = db.transaction(param.tableNm, isRead ? 'readonly' : 'readwrite');
        const store = transaction.objectStore(param.tableNm);

        const responseContext = { data: value };


        transaction.oncomplete = () => {
            if (opt && typeof opt.success === 'function') opt.success(responseContext.data);
        }

        transaction.onerror = e => {
            console.error(`${cmd} 작업 중 트랜잭션 에러 발생: `, e.target.error);
            if (opt && typeof opt.error === 'function') {
                opt.error(e.target.error);
            }
        }

        if (typeof queryObj[cmd] === 'function') queryObj[cmd]({ responseContext, opt, store });

    }

}