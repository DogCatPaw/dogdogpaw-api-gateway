GET
/api/member/stories
작성한 일지 조회(마이페이지)


일상일지 / 입양 후기 일지 모두 조회하는 API입니다.타입에 DAILY, REVIEW, ADOPTION, DONATION 선택하세요.

Parameters
Try it out
Name	Description
cursor
integer($int64)
(query)
cursor
size
integer($int32)
(query)
Default value : 9

9
type
string
(query)
Available values : DAILY, REVIEW, ADOPTION, DONATION


--
Responses
Code	Description	Links
COMMON400	
잘못된 요청입니다.

Media type

*/*
Example Value
Schema
{
  "isSuccess": true,
  "status": "100 CONTINUE",
  "code": "string",
  "message": "string",
  "result": {
    "stories": [
      {
        "storyId": 0,
        "profileUrl": "string",
        "memberName": "string",
        "title": "string",
        "images": "string",
        "content": "string",
        "breed": "MALTESE",
        "petName": "string",
        "likeCount": 0,
        "liked": true,
        "commentCount": 0
      }
    ],
    "nextCursor": 0
  }
}
No links
COMMON200	
성공입니다

Media type

*/*
Example Value
Schema
{
  "isSuccess": true,
  "status": "100 CONTINUE",
  "code": "string",
  "message": "string",
  "result": {
    "stories": [
      {
        "storyId": 0,
        "profileUrl": "string",
        "memberName": "string",
        "title": "string",
        "images": "string",
        "content": "string",
        "breed": "MALTESE",
        "petName": "string",
        "likeCount": 0,
        "liked": true,
        "commentCount": 0
      }
    ],
    "nextCursor": 0
  }
}


GET
/api/member/profile
내 프로필 조회(마이페이지)


마이페이지 상단의 내 프로필 정보를 조회하는 API입니다.

Parameters
Try it out
No parameters

Responses
Code	Description	Links
COMMON201	
성공입니다

Media type

*/*
Example Value
Schema
{
  "isSuccess": true,
  "status": "100 CONTINUE",
  "code": "string",
  "message": "string",
  "result": {
    "walletAddress": "string",
    "profileImage": "string",
    "username": "string",
    "nickname": "string",
    "phoneNumber": "string",
    "createdAt": "2025-10-30T09:32:33.324Z"
  }
}
No links
MEMBER_404	
회원이 없습니다.

Media type

*/*
Example Value
Schema
{
  "isSuccess": true,
  "status": "100 CONTINUE",
  "code": "string",
  "message": "string",
  "result": {
    "walletAddress": "string",
    "profileImage": "string",
    "username": "string",
    "nickname": "string",
    "phoneNumber": "string",
    "createdAt": "2025-10-30T09:32:33.325Z"
  }
}